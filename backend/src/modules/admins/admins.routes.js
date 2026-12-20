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
import { createAndSendInvite } from './invite.shared.js';
import { requirePermission, permissionsFor, ROLES } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';

const router = express.Router();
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

const activeSuperAdmins = () => Admin.countDocuments({ role: 'super_admin', status: 'active' });
const revokeSessions = (adminId) => Session.updateMany({ adminId: String(adminId), revokedAt: null }, { $set: { revokedAt: new Date() } });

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

async function loadTarget(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Admin not found');
  const admin = await Admin.findById(req.params.id);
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

// ---------- invites ----------

router.post('/invites', async (req, res) => {
  const b = req.body ?? {};
  const email = text(b.email, 'Email', { max: 320 }).toLowerCase();
  if (!EMAIL.test(email)) throw httpError(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
  const name = text(b.name, 'Name', { min: 2, max: 80 });
  const role = roleOf(b.role);

  if (await Admin.exists({ email })) throw httpError(409, 'ALREADY_EXISTS', 'An admin with this email already exists.');
  const open = await AdminInvite.findOne({ kind: 'invite', email, usedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } });
  if (open) throw httpError(409, 'INVITE_PENDING', 'This email already has an invite that has not expired. Resend or revoke it.');

  const _id = new mongoose.Types.ObjectId();
  await auditLog({ req, action: 'admin.invite', targetType: 'admin_invite', targetId: String(_id), after: { email, role }, strict: true });
  await AdminInvite.updateMany({ kind: 'invite', email, usedAt: null, revokedAt: null }, { $set: { revokedAt: new Date() } }); // old expired ones
  const { invite, devLink } = await createAndSendInvite({ _id, kind: 'invite', email, name, role, invitedBy: { id: req.user.id, name: req.user.name } });
  res.status(201).json({ data: { ...toInvite(invite), ...(devLink && { devLink }) } });
});

async function loadInvite(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Invite not found');
  const inv = await AdminInvite.findOne({ _id: req.params.id, kind: 'invite', usedAt: null, revokedAt: null });
  if (!inv) throw httpError(404, 'NOT_FOUND', 'Invite not found');
  return inv;
}

router.post('/invites/:id/resend', async (req, res) => {
  const inv = await loadInvite(req);
  await auditLog({ req, action: 'admin.invite_resend', targetType: 'admin_invite', targetId: String(inv._id), after: { role: inv.role }, strict: true });
  // The new link is made first: if the email cannot be sent, the old link still works.
  const { invite, devLink } = await createAndSendInvite({ kind: 'invite', email: inv.email, name: inv.name, role: inv.role, invitedBy: { id: req.user.id, name: req.user.name } });
  await AdminInvite.updateOne({ _id: inv._id }, { $set: { revokedAt: new Date() } });
  res.json({ data: { ...toInvite(invite), ...(devLink && { devLink }) } });
});

router.delete('/invites/:id', async (req, res) => {
  const inv = await loadInvite(req);
  await auditLog({ req, action: 'admin.invite_revoke', targetType: 'admin_invite', targetId: String(inv._id), strict: true });
  await AdminInvite.updateOne({ _id: inv._id, usedAt: null }, { $set: { revokedAt: new Date() } });
  res.json({ data: { ok: true } });
});

// ---------- change an admin ----------

router.patch('/:id/role', async (req, res) => {
  const target = await loadTarget(req);
  notSelf(req, target, 'role');
  const role = roleOf((req.body ?? {}).role);
  const reason = reasonOf(req);
  if (role === target.role) throw httpError(400, 'VALIDATION_ERROR', 'That is already this admin\'s role.');

  const losesSuper = target.role === 'super_admin' && target.status === 'active';
  if (losesSuper && (await activeSuperAdmins()) - 1 < MIN_SUPER_ADMINS) {
    throw httpError(409, 'MIN_SUPER_ADMINS', `At least ${MIN_SUPER_ADMINS} active Super Admins must exist. Invite another Super Admin first.`);
  }

  await auditLog({ req, action: 'role.change', targetType: 'admin', targetId: String(target._id), reason, before: { role: target.role }, after: { role }, strict: true });
  const done = await Admin.updateOne({ _id: target._id, role: target.role }, { $set: { role } });
  if (!done.modifiedCount) throw httpError(409, 'CONFLICT', 'This admin was changed by someone else. Reload and try again.');

  // Two Super Admins demoted at the same moment could both pass the check above. Put this one back if so.
  if (losesSuper && (await activeSuperAdmins()) < MIN_SUPER_ADMINS) {
    await Admin.updateOne({ _id: target._id }, { $set: { role: 'super_admin' } });
    throw httpError(409, 'MIN_SUPER_ADMINS', `At least ${MIN_SUPER_ADMINS} active Super Admins must exist.`);
  }
  res.json({ data: toAdmin({ ...target.toObject(), role }) });
});

router.post('/:id/deactivate', async (req, res) => {
  const target = await loadTarget(req);
  notSelf(req, target);
  const reason = reasonOf(req);
  if (target.status !== 'active') throw httpError(409, 'CONFLICT', 'This admin is already deactivated.');
  if (target.role === 'super_admin' && (await activeSuperAdmins()) - 1 < MIN_SUPER_ADMINS) {
    throw httpError(409, 'MIN_SUPER_ADMINS', `At least ${MIN_SUPER_ADMINS} active Super Admins must exist. Invite another Super Admin first.`);
  }

  await auditLog({ req, action: 'admin.deactivate', targetType: 'admin', targetId: String(target._id), reason, before: { status: 'active' }, after: { status: 'deactivated' }, strict: true });
  await Admin.updateOne({ _id: target._id }, { $set: { status: 'deactivated', trustedDevices: [] } });
  await revokeSessions(target._id);
  if (target.role === 'super_admin' && (await activeSuperAdmins()) < MIN_SUPER_ADMINS) {
    await Admin.updateOne({ _id: target._id }, { $set: { status: 'active' } });
    throw httpError(409, 'MIN_SUPER_ADMINS', `At least ${MIN_SUPER_ADMINS} active Super Admins must exist.`);
  }
  res.json({ data: toAdmin({ ...target.toObject(), status: 'deactivated' }) });
});

router.post('/:id/reactivate', async (req, res) => {
  const target = await loadTarget(req);
  notSelf(req, target);
  const reason = reasonOf(req);
  if (target.status === 'active') throw httpError(409, 'CONFLICT', 'This admin is already active.');
  await auditLog({ req, action: 'admin.reactivate', targetType: 'admin', targetId: String(target._id), reason, before: { status: target.status }, after: { status: 'active' }, strict: true });
  await Admin.updateOne({ _id: target._id }, { $set: { status: 'active', failedAttempts: 0 }, $unset: { lockedUntil: 1 } });
  res.json({ data: toAdmin({ ...target.toObject(), status: 'active' }) });
});

router.post('/:id/force-signout', async (req, res) => {
  const target = await loadTarget(req);
  notSelf(req, target);
  const reason = reasonOf(req);
  await auditLog({ req, action: 'admin.force_signout', targetType: 'admin', targetId: String(target._id), reason, strict: true });
  const r = await revokeSessions(target._id);
  res.json({ data: { ok: true, signedOut: r.modifiedCount ?? 0 } });
});

router.post('/:id/reset-2fa', async (req, res) => {
  const target = await loadTarget(req);
  notSelf(req, target);
  const reason = reasonOf(req);
  if (target.status !== 'active') throw httpError(409, 'CONFLICT', 'Reactivate this admin first.');

  await auditLog({ req, action: 'admin.reset_2fa', targetType: 'admin', targetId: String(target._id), reason, strict: true });
  await Admin.updateOne(
    { _id: target._id },
    {
      $set: { 'twoFactor.enabled': false, 'twoFactor.backupCodes': [], trustedDevices: [] },
      $unset: { 'twoFactor.secret': 1, 'twoFactor.pendingSecret': 1, 'twoFactor.pendingExpires': 1, lastTotpStep: 1, challengeHash: 1 },
    }
  );
  await revokeSessions(target._id);
  await AdminInvite.updateMany({ kind: 'reset_2fa', adminId: String(target._id), usedAt: null, revokedAt: null }, { $set: { revokedAt: new Date() } });
  const { invite, devLink } = await createAndSendInvite({ kind: 'reset_2fa', email: target.email, name: target.name, adminId: String(target._id), invitedBy: { id: req.user.id, name: req.user.name } });
  res.json({ data: { ok: true, expiresAt: invite.expiresAt, ...(devLink && { devLink }) } });
});

export default router;