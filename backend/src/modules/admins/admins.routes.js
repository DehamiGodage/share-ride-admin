/*
  ADMIN ACCOUNTS API (P24)         Super Admin only (permission area "admin_accounts")

    GET    /admin/admins                      all admins
    GET    /admin/admins/roles                the four roles and what each may do (read-only)
    GET    /admin/admins/invites              invites not used yet
    POST   /admin/admins/invites              { email, name, role }            invite by email (link valid 48 hours)
    POST   /admin/admins/invites/:id/resend                                    new link, new 48 hours
    DELETE /admin/admins/invites/:id                                           revoke
    PATCH  /admin/admins/:id/role             { role, reason }
    POST   /admin/admins/:id/deactivate       { reason }
    POST   /admin/admins/:id/reactivate       { reason }
    POST   /admin/admins/:id/force-signout    { reason }
    POST   /admin/admins/:id/reset-2fa        { reason }                       the admin sets up a new authenticator from an emailed link

  Rules (design document, P24):
    - at least two ACTIVE Super Admins must always exist
    - nobody can change their own role (and nobody deactivates, signs out or resets themselves here: use "My account")
    - every admin has 2-step verification (a reset admin cannot sign in until they set it up again)
    - every change is audited. Like maintenance mode and reveal, the audit entry is written FIRST and strictly:
      if it cannot be saved, nothing changes.
*/
import express from 'express';
import mongoose from 'mongoose';
import Admin from './admin.model.js';
import AdminInvite from './adminInvite.model.js';
import Session from '../auth/session.model.js';
import { adminChange, record, revokeLink, adminError } from './invite.shared.js';
import { requirePermission, permissionsFor, ROLES } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(requirePermission('admin_accounts', 'full'));

const MIN_SUPER_ADMINS = 2;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

const toAdmin = (a) => ({
  id: String(a._id),
  name: a.name,
  email: a.email,
  role: a.role,
  status: a.status,
  twoFactorEnabled: a.twoFactor?.enabled === true,
  lastLoginAt: a.lastLoginAt ?? null,
  createdAt: a.createdAt,
});

const toInvite = (i, now = new Date()) => ({
  id: String(i._id),
  email: i.email,
  name: i.name,
  role: i.role,
  expiresAt: i.expiresAt,
  expired: i.expiresAt <= now,
  invitedBy: i.invitedBy?.name ?? null,
  createdAt: i.createdAt,
});

function text(value, name, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw httpError(400, 'VALIDATION_ERROR', `${name} is required`);
  const t = value.trim();
  if (t.length < min || t.length > max) throw httpError(400, 'VALIDATION_ERROR', `${name} must be ${min} to ${max} characters`);
  return t;
}
const reasonOf = (req) => text((req.body ?? {}).reason, 'A reason', { min: 5, max: 300 });
const roleOf = (v) => {
  if (!ROLES.includes(v)) throw httpError(400, 'VALIDATION_ERROR', `role must be one of: ${ROLES.join(', ')}`);
  return v;
};

async function loadTarget(req, session) {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Admin not found');
  const admin = await Admin.findById(req.params.id).session(session);
  if (!admin) throw httpError(404, 'NOT_FOUND', 'Admin not found');
  return admin;
}
const notSelf = (req, admin, what) => {
  if (String(admin._id) === req.user.id) {
    throw httpError(403, 'SELF_CHANGE_NOT_ALLOWED', what === 'role' ? 'Nobody can change their own role.' : 'You cannot do this to your own account here. Use My account instead.');
  }
};

// ---------- read ----------

router.get('/', async (req, res) => {
  const rows = await Admin.find({}).sort({ name: 1 }).lean();
  res.json({ data: rows.map(toAdmin), meta: { total: rows.length, activeSuperAdmins: rows.filter((a) => a.role === 'super_admin' && a.status === 'active').length, minSuperAdmins: MIN_SUPER_ADMINS } });
});

router.get('/roles', (req, res) => {
  res.json({ data: ROLES.map((role) => ({ role, permissions: permissionsFor(role) })) });
});

router.get('/invites', async (req, res) => {
  const now = new Date();
  const rows = await AdminInvite.find({ kind: 'invite', usedAt: null, revokedAt: null }).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ data: rows.map((i) => toInvite(i, now)) });
});

// ---------- invitations ----------
const open = { usedAt: null, revokedAt: null };
const inviteData = ({ invite, devLink }) => ({ ...toInvite(invite), ...(devLink && { devLink }) });
const conflict = () => httpError(409, 'CONFLICT', 'The account changed. Refresh and try again.');

async function loadInvite(id, session) {
  if (!mongoose.isObjectIdOrHexString(id)) throw httpError(404, 'NOT_FOUND', 'Invite not found');
  const inv = await AdminInvite.findOne({ _id: id, kind: 'invite', ...open }).session(session);
  if (!inv) throw httpError(404, 'NOT_FOUND', 'Invite not found');
  return inv;
}

async function replaceInvite(req, session, issue, fields, previous = null) {
  const { email, name, role } = fields;
  if (await Admin.exists({ email }).session(session)) {
    throw httpError(409, 'ALREADY_EXISTS', 'An admin with this email already exists.');
  }
  const filter = { kind: 'invite', email, ...open };
  const existing = await AdminInvite.findOne({
    ...filter, expiresAt: { $gt: new Date() }, ...(previous && { _id: { $ne: previous._id } }),
  }).session(session);
  if (existing) throw httpError(409, 'INVITE_PENDING', 'A pending invite exists. Resend or revoke it.');

  const _id = new mongoose.Types.ObjectId();
  const action = previous ? 'admin.invite_resend' : 'admin.invite';
  await record(req, session, action, 'admin_invite', previous?._id ?? _id, { after: { role } });
  await AdminInvite.updateMany(filter, revokeLink(), { session });
  return inviteData(await issue({ _id, kind: 'invite', email, name, role }));
}

router.post('/invites', async (req, res) => {
  const b = req.body ?? {};
  const email = text(b.email, 'Email', { max: 320 }).toLowerCase();
  if (!EMAIL.test(email)) throw httpError(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
  const name = text(b.name, 'Name', { min: 2, max: 80 });
  const role = roleOf(b.role);
  const data = await adminChange(req, (session, issue) =>
    replaceInvite(req, session, issue, { email, name, role }));
  res.status(201).json({ data });
});

router.post('/invites/:id/resend', async (req, res) => {
  const data = await adminChange(req, async (session, issue) => {
    const inv = await loadInvite(req.params.id, session);
    return replaceInvite(req, session, issue, inv, inv);
  });
  res.json({ data });
});

router.delete('/invites/:id', async (req, res) => {
  await adminChange(req, async session => {
    const inv = await loadInvite(req.params.id, session);
    await record(req, session, 'admin.invite_revoke', 'admin_invite', inv._id);
    const done = await AdminInvite.updateOne({ _id: inv._id, ...open }, revokeLink(), { session });
    if (!done.matchedCount) throw conflict();
  });
  res.json({ data: { ok: true } });
});

// ---------- changes to one account ----------
async function keepTwoSupers(target, session) {
  if (target.status !== 'active' || target.role !== 'super_admin') return;
  const count = await Admin.countDocuments({ role: 'super_admin', status: 'active' }).session(session);
  if (count <= MIN_SUPER_ADMINS) {
    throw httpError(409, 'MIN_SUPER_ADMINS', 'At least two active Super Admins must remain. Invite another first.');
  }
}

async function saveChange(target, update, session) {
  const done = await Admin.updateOne(
    { _id: target._id, role: target.role, status: target.status },
    update, { session, runValidators: true }
  );
  if (!done.matchedCount) throw conflict();
}

function revokeSessions(adminId, session) {
  return Session.updateMany({ adminId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
}

function modify(action) {
  return async (req, res) => {
    const data = await adminChange(req, async (session, issue) => {
      const target = await loadTarget(req, session);
      notSelf(req, target, action);
      const reason = reasonOf(req);
      const id = String(target._id);
      const snapshot = toAdmin(target);
      const audit = (name, details) => record(req, session, name, 'admin', id, { reason, ...details });

      if (action === 'role') {
        const role = roleOf(req.body.role);
        if (role === target.role) throw httpError(400, 'VALIDATION_ERROR', 'That is already this admin’s role.');
        await keepTwoSupers(target, session);
        await audit('role.change', { before: { role: target.role }, after: { role } });
        await saveChange(target, { $set: { role } }, session);
        return { ...snapshot, role };
      }

      if (action === 'reactivate') {
        if (target.status === 'active') throw conflict();
        await audit('admin.reactivate', { before: { status: target.status }, after: { status: 'active' } });
        await saveChange(target, { $set: { status: 'active', failedAttempts: 0 }, $unset: { lockedUntil: 1 } }, session);
        return { ...snapshot, status: 'active' };
      }

      if (action === 'force-signout') {
        await audit('admin.force_signout');
        const result = await revokeSessions(id, session);
        return { ok: true, signedOut: result.modifiedCount ?? 0 };
      }

      if (target.status !== 'active') throw httpError(409, 'CONFLICT', 'Reactivate this admin first.');
      const resetLinks = { kind: 'reset_2fa', adminId: id, ...open };
      if (action === 'deactivate') {
        await keepTwoSupers(target, session);
        await audit('admin.deactivate', { before: { status: 'active' }, after: { status: 'deactivated' } });
        await saveChange(target, {
          $set: { status: 'deactivated', trustedDevices: [] },
          $unset: { challengeHash: 1, resetHash: 1, resetExpires: 1 },
        }, session);
        await revokeSessions(id, session);
        await AdminInvite.updateMany(resetLinks, revokeLink(), { session });
        return { ...snapshot, status: 'deactivated' };
      }

      if (action !== 'reset-2fa') throw httpError(400, 'VALIDATION_ERROR', 'Unknown action.');
      await audit('admin.reset_2fa');
      await saveChange(target, {
        $set: { 'twoFactor.enabled': false, 'twoFactor.backupCodes': [], trustedDevices: [] },
        $unset: {
          'twoFactor.secret': 1, 'twoFactor.pendingSecret': 1, 'twoFactor.pendingExpires': 1,
          lastTotpStep: 1, challengeHash: 1, resetHash: 1, resetExpires: 1,
        },
      }, session);
      await revokeSessions(id, session);
      await AdminInvite.updateMany(resetLinks, revokeLink(), { session });
      const { invite, devLink } = await issue({
        kind: 'reset_2fa', adminId: id, email: target.email, name: target.name,
      });
      return { ok: true, expiresAt: invite.expiresAt, ...(devLink && { devLink }) };
    });
    res.json({ data });
  };
}

router.patch('/:id/role', modify('role'));
for (const action of ['deactivate', 'reactivate', 'force-signout', 'reset-2fa']) {
  router.post('/:id/' + action, modify(action));
}
router.use(adminError);
export default router;
