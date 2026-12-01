/*
  ACCOUNT MODULE: "My account & security" (P25)

    GET    /admin/account                      my profile, preferences and 2-step status
    PATCH  /admin/account                      change name, alert emails, time zone, language
    POST   /admin/account/change-password      { currentPassword, newPassword }
    POST   /admin/account/2fa/setup            { currentPassword }  -> { secret, otpauthUrl, qrDataUrl }
    POST   /admin/account/2fa/confirm          { code }             -> { backupCodes }  (shown once)
    POST   /admin/account/2fa/backup-codes     { currentPassword }  -> { backupCodes }  (shown once)
    GET    /admin/account/sessions             my signed-in browsers
    DELETE /admin/account/sessions/:id         sign one of them out
    GET    /admin/account/trusted-devices      browsers that skip the 2-step code (30 days)
    DELETE /admin/account/trusted-devices/:id  make one browser enter a code again
    DELETE /admin/account/trusted-devices      the same for all of them

  Every signed-in admin may use these, and only for THEIR OWN account: the id always comes from the
  access token (req.user), never from the URL or the body. So there is no requirePermission here.
*/
import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import otplib from 'otplib';
import Admin from '../admins/admin.model.js';
import Session from '../auth/session.model.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { hashPassword, verifyPassword, checkPolicy } from '../../core/passwords.js';
import { encrypt, decrypt } from '../../core/secretBox.js';
import { newBackupCodes } from '../../core/tokens.js';

const { authenticator } = otplib;
authenticator.options = { window: 1 };

const router = express.Router();

const ALERT_KEYS = ['sos', 'newApplications', 'reportsAssigned', 'systemAlerts'];
const TIME_ZONES = ['Asia/Colombo'];
const LANGUAGES = ['en'];
const NAME_MIN = 2;
const NAME_MAX = 80;
const SETUP_MS = 10 * 60 * 1000; // a half-finished authenticator setup is forgotten after 10 minutes
const DEFAULT_ALERTS = { sos: true, newApplications: true, reportsAssigned: true, systemAlerts: false };

// Routes that check the current password could be used to guess it with a stolen token, so slow them down.
const passwordLimiter = rateLimit({
  windowMs: 15 * 60000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
});

/*
  loadMe: the signed-in admin's own record.
  "select" adds secret fields only for the routes that need them (they are select:false in the model).
  The development sign-in skip has no real admin or session, so account pages say so instead of failing oddly.
*/
async function loadMe(req, select = '') {
  if (!req.user?.sessionId || !mongoose.isValidObjectId(req.user.id)) {
    throw httpError(403, 'REAL_SIGN_IN_REQUIRED', 'Account pages need a real sign-in. The development skip has no account.');
  }
  const admin = await Admin.findOne({ _id: req.user.id, status: 'active' }).select(select);
  if (!admin) throw httpError(401, 'UNAUTHENTICATED', 'Please sign in again.');
  return admin;
}

// The shape P25 expects. Never include hashes, the secret or the backup codes themselves.
function toAccount(a) {
  const codes = a.twoFactor?.backupCodes || [];
  return {
    id: String(a._id),
    name: a.name,
    email: a.email,
    role: a.role,
    photoUrl: null,
    twoFactorEnabled: a.twoFactor?.enabled === true,
    backupCodesRemaining: codes.filter((c) => !c.usedAt).length,
    alertPreferences: { ...DEFAULT_ALERTS, ...(a.alertPreferences?.toObject?.() ?? a.alertPreferences ?? {}) },
    timeZone: a.timeZone || 'Asia/Colombo',
    language: a.language || 'en',
    lastLoginAt: a.lastLoginAt || null,
  };
}

// Wrong current password: audited, and answered with 400 (not 401, which would sign the admin out in the browser).
async function confirmPassword(req, admin, password, action) {
  const ok = typeof password === 'string' && Buffer.byteLength(password, 'utf8') <= 72
    && await verifyPassword(password, admin.passwordHash);
  if (!ok) {
    await auditLog({ req, action, targetType: 'admin', targetId: String(admin._id), result: 'failure', reason: 'Wrong current password' });
    throw httpError(400, 'VALIDATION_ERROR', 'Your current password is incorrect.');
  }
}

// ---------- GET /admin/account ----------
router.get('/', async (req, res) => {
  const admin = await loadMe(req, '+twoFactor.backupCodes');
  res.json({ data: toAccount(admin) });
});

// ---------- PATCH /admin/account ----------
router.patch('/', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const unknown = Object.keys(body).filter((k) => !['name', 'alertPreferences', 'timeZone', 'language'].includes(k));
  if (unknown.length) throw httpError(400, 'VALIDATION_ERROR', `You cannot change: ${unknown.join(', ')}.`);

  const admin = await loadMe(req, '+twoFactor.backupCodes');
  const before = toAccount(admin);
  const set = {};

  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < NAME_MIN || name.length > NAME_MAX) throw httpError(400, 'VALIDATION_ERROR', `Name must be ${NAME_MIN} to ${NAME_MAX} characters.`);
    set.name = name;
  }
  if (body.alertPreferences !== undefined) {
    const prefs = body.alertPreferences;
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw httpError(400, 'VALIDATION_ERROR', 'Alert preferences are not valid.');
    for (const [key, value] of Object.entries(prefs)) {
      if (!ALERT_KEYS.includes(key) || typeof value !== 'boolean') throw httpError(400, 'VALIDATION_ERROR', `Alert preference "${key}" is not valid.`);
      set[`alertPreferences.${key}`] = value;
    }
  }
  if (body.timeZone !== undefined) {
    if (!TIME_ZONES.includes(body.timeZone)) throw httpError(400, 'VALIDATION_ERROR', 'That time zone is not available.');
    set.timeZone = body.timeZone;
  }
  if (body.language !== undefined) {
    if (!LANGUAGES.includes(body.language)) throw httpError(400, 'VALIDATION_ERROR', 'That language is not available yet.');
    set.language = body.language;
  }
  if (!Object.keys(set).length) throw httpError(400, 'VALIDATION_ERROR', 'Nothing to change.');

  await Admin.updateOne({ _id: admin._id }, { $set: set });
  const fresh = await loadMe(req, '+twoFactor.backupCodes');
  const after = toAccount(fresh);

  await auditLog({
    req, action: 'account.update', targetType: 'admin', targetId: String(admin._id),
    before: { name: before.name, alertPreferences: before.alertPreferences, timeZone: before.timeZone, language: before.language },
    after: { name: after.name, alertPreferences: after.alertPreferences, timeZone: after.timeZone, language: after.language },
  });
  res.json({ data: after });
});

// ---------- POST /admin/account/change-password ----------
router.post('/change-password', passwordLimiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const admin = await loadMe(req, '+passwordHash');
  await confirmPassword(req, admin, currentPassword, 'account.password_change');

  const problem = checkPolicy(newPassword);
  if (problem) throw httpError(400, 'VALIDATION_ERROR', problem);
  if (newPassword === currentPassword) throw httpError(400, 'VALIDATION_ERROR', 'The new password must be different from the current one.');

  const passwordHash = await hashPassword(newPassword);
  await Admin.updateOne(
    { _id: admin._id },
    { $set: { passwordHash, passwordChangedAt: new Date(), trustedDevices: [] }, $unset: { resetHash: 1, resetExpires: 1 } }
  );
  // Sign out every OTHER browser. This one stays signed in. Revoked sessions stop working at once
  // because core/auth.js checks the session row on every request.
  await Session.updateMany(
    { adminId: String(admin._id), revokedAt: null, _id: { $ne: req.user.sessionId } },
    { $set: { revokedAt: new Date() } }
  );
  await auditLog({ req, action: 'account.password_change', targetType: 'admin', targetId: String(admin._id) });
  res.json({ data: { ok: true } });
});

// ---------- POST /admin/account/2fa/setup ----------
// Makes a NEW secret and keeps it as "pending". The old authenticator keeps working until /confirm succeeds.
router.post('/2fa/setup', passwordLimiter, async (req, res) => {
  const admin = await loadMe(req, '+passwordHash');
  await confirmPassword(req, admin, (req.body || {}).currentPassword, 'account.2fa_change');

  const secret = authenticator.generateSecret();
  await Admin.updateOne(
    { _id: admin._id },
    { $set: { 'twoFactor.pendingSecret': encrypt(secret), 'twoFactor.pendingExpires': new Date(Date.now() + SETUP_MS) } }
  );
  const otpauthUrl = authenticator.keyuri(admin.email, 'Share-Ride Admin', secret);
  const { default: QRCode } = await import('qrcode'); // npm i qrcode
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 180 });
  res.json({ data: { secret, otpauthUrl, qrDataUrl } });
});

// ---------- POST /admin/account/2fa/confirm ----------
router.post('/2fa/confirm', async (req, res) => {
  const code = String((req.body || {}).code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw httpError(400, 'VALIDATION_ERROR', 'Enter the 6-digit code from your app.');

  const admin = await loadMe(req, '+twoFactor.pendingSecret +twoFactor.pendingExpires');
  const pending = admin.twoFactor?.pendingSecret;
  if (!pending || !admin.twoFactor.pendingExpires || admin.twoFactor.pendingExpires < new Date()) {
    throw httpError(400, 'VALIDATION_ERROR', 'This setup expired. Start again.');
  }

  const delta = authenticator.checkDelta(code, decrypt(pending));
  if (delta === null) {
    await auditLog({ req, action: 'account.2fa_change', targetType: 'admin', targetId: String(admin._id), result: 'failure', reason: 'Wrong setup code' });
    throw httpError(400, 'VALIDATION_ERROR', 'That code is not correct. Check your app and try again.');
  }

  const { plain, hashed } = newBackupCodes();
  // Only succeeds while this same pending secret is still in place (a second tab cannot apply it twice).
  const done = await Admin.findOneAndUpdate(
    { _id: admin._id, 'twoFactor.pendingSecret': pending },
    {
      $set: {
        'twoFactor.secret': pending,
        'twoFactor.enabled': true,
        'twoFactor.backupCodes': hashed.map((hash) => ({ hash })),
        lastTotpStep: Math.floor(Date.now() / 30000) + delta, // this code cannot be replayed to sign in
        trustedDevices: [],                                  // "trusted" browsers must use the new app
      },
      $unset: { 'twoFactor.pendingSecret': 1, 'twoFactor.pendingExpires': 1 },
    }
  );
  if (!done) throw httpError(400, 'VALIDATION_ERROR', 'This setup was already used. Start again.');

  await auditLog({ req, action: 'account.2fa_change', targetType: 'admin', targetId: String(admin._id) });
  res.json({ data: { backupCodes: plain } });
});

// ---------- POST /admin/account/2fa/backup-codes ----------
router.post('/2fa/backup-codes', passwordLimiter, async (req, res) => {
  const admin = await loadMe(req, '+passwordHash');
  await confirmPassword(req, admin, (req.body || {}).currentPassword, 'account.backup_codes_regenerate');

  const { plain, hashed } = newBackupCodes();
  await Admin.updateOne({ _id: admin._id }, { $set: { 'twoFactor.backupCodes': hashed.map((hash) => ({ hash })) } });
  await auditLog({ req, action: 'account.backup_codes_regenerate', targetType: 'admin', targetId: String(admin._id) });
  res.json({ data: { backupCodes: plain } });
});

// ---------- GET /admin/account/sessions ----------
router.get('/sessions', async (req, res) => {
  const admin = await loadMe(req);
  const now = new Date();
  const rows = await Session.find({
    adminId: String(admin._id), revokedAt: null, expiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now },
  }).sort({ lastSeenAt: -1 }).limit(50).lean();

  const data = rows.map((s) => ({
    id: String(s._id),
    device: s.userAgent || '',
    ip: s.ip || '',
    signedInAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    current: String(s._id) === String(req.user.sessionId),
  }));
  res.json({ data, meta: { page: 1, limit: data.length, total: data.length } });
});

// ---------- DELETE /admin/account/sessions/:id ----------
router.delete('/sessions/:id', async (req, res) => {
  const admin = await loadMe(req);
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Session not found.');

  // adminId is part of the filter, so you can only sign out YOUR OWN devices.
  const result = await Session.updateOne(
    { _id: req.params.id, adminId: String(admin._id), revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  if (!result.matchedCount) throw httpError(404, 'NOT_FOUND', 'Session not found.');

  await auditLog({ req, action: 'account.session_revoke', targetType: 'session', targetId: req.params.id });
  res.json({ data: { ok: true } });
});

// ---------- GET /admin/account/trusted-devices ----------
// Browsers where "trust this device" was ticked at sign-in. They skip the 2-step code until expiresAt.
router.get('/trusted-devices', async (req, res) => {
  const admin = await loadMe(req, '+trustedDevices');
  const now = new Date();
  const data = (admin.trustedDevices || [])
    .filter((d) => d.expiresAt > now)
    .sort((a, b) => b.expiresAt - a.expiresAt)
    .map((d) => ({ id: String(d._id), device: d.userAgent || '', expiresAt: d.expiresAt })); // never the hash
  res.json({ data, meta: { page: 1, limit: data.length, total: data.length } });
});

// ---------- DELETE /admin/account/trusted-devices/:id ----------
router.delete('/trusted-devices/:id', async (req, res) => {
  const admin = await loadMe(req);
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Trusted device not found.');

  // $pull on MY record only, so nobody can remove another admin's trusted browser.
  const result = await Admin.updateOne({ _id: admin._id }, { $pull: { trustedDevices: { _id: req.params.id } } });
  if (!result.modifiedCount) throw httpError(404, 'NOT_FOUND', 'Trusted device not found.');

  await auditLog({ req, action: 'account.trusted_device_revoke', targetType: 'admin', targetId: String(admin._id), after: { removed: 1 } });
  res.json({ data: { ok: true } });
});

// ---------- DELETE /admin/account/trusted-devices ----------
router.delete('/trusted-devices', async (req, res) => {
  const admin = await loadMe(req, '+trustedDevices');
  const removed = (admin.trustedDevices || []).length;
  await Admin.updateOne({ _id: admin._id }, { $set: { trustedDevices: [] } });

  await auditLog({ req, action: 'account.trusted_device_revoke', targetType: 'admin', targetId: String(admin._id), after: { removed } });
  res.json({ data: { ok: true, removed } });
});

export default router;
