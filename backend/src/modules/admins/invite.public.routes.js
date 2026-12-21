/*
  ACCEPT AN EMAILED LINK (no sign-in needed; the secret link token is the credential)    mounted at /auth/invite

    GET  /auth/invite/:token            what the link is for: { kind, email, name, role }
    POST /auth/invite/:token/start      { password }  -> a new authenticator secret and QR code
    POST /auth/invite/:token/complete   { code }      -> creates / re-enables the account, returns the 10 backup codes (shown once)

  kind "invite":     choose a password (12+ characters), set up the authenticator -> the Admin account is created
  kind "reset_2fa":  confirm the CURRENT password, set up a new authenticator       -> 2-step is switched back on

  Safety: the token is long and random and stored only as a hash. A link works once, for 48 hours. Five wrong
  passwords or codes cancel it. Every answer for a bad link is the same, so nothing can be learned from it.
*/
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import otplib from 'otplib';
import Admin from './admin.model.js';
import AdminInvite from './adminInvite.model.js';
import { MAX_ATTEMPTS, transaction, revokeLink, clearSetup, record, adminError } from './invite.shared.js';
import { httpError } from '../../core/httpError.js';
import mongoose from 'mongoose';
import QRCode from 'qrcode';
import { sha256, newBackupCodes } from '../../core/tokens.js';
import { encrypt, decrypt } from '../../core/secretBox.js';
import { hashPassword, verifyPassword, checkPolicy } from '../../core/passwords.js';

const authenticator = otplib.authenticator.clone({ window: 1 });
const router = express.Router();
router.use((req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
});
router.use(rateLimit({
  windowMs: 15 * 60000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
}));

const gone = () => httpError(410, 'INVITE_INVALID', 'This link is no longer valid. Ask a Super Admin for a new one.');
const usable = () => ({
  usedAt: null, revokedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS },
});

async function loadInvite(token, session) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw gone();
  const query = AdminInvite.findOne({ tokenHash: sha256(token), ...usable() });
  if (session) query.session(session).select('+pendingSecret +passwordHash +passwordStamp');
  const inv = await query;
  if (!inv) throw gone();
  return inv;
}

router.get('/:token', async (req, res) => {
  const inv = await loadInvite(req.params.token);
  res.json({ data: { kind: inv.kind, email: inv.email, name: inv.name ?? null, role: inv.role ?? null } });
});

async function resetTarget(inv, session) {
  const admin = await Admin.findOne({
    _id: inv.adminId, email: inv.email, status: 'active', 'twoFactor.enabled': false,
  }).session(session).select('+passwordHash');
  if (!admin) throw gone();
  return admin;
}

// Commit invalid-attempt counters before sending the validation error.
async function wrong(inv, session, message) {
  const lastAttempt = inv.attempts + 1 >= MAX_ATTEMPTS;
  const result = await AdminInvite.updateOne(
    { _id: inv._id, ...usable(), attempts: inv.attempts },
    { $inc: { attempts: 1 }, ...(lastAttempt ? revokeLink() : {}) }, { session }
  );
  if (!result.matchedCount) throw gone();
  return { error: lastAttempt ? gone() : httpError(400, 'VALIDATION_ERROR', message) };
}

function step(handler) {
  return async (req, res) => {
    const result = await transaction(async session => {
      const inv = await loadInvite(req.params.token, session);
      return handler(req.body ?? {}, inv, session, req);
    });
    if (result.error) throw result.error;
    res.json({ data: result.data });
  };
}

router.post('/:token/start', step(async (body, inv, session) => {
  const password = typeof body.password === 'string' ? body.password : '';
  const set = {};
  if (inv.kind === 'invite') {
    const problem = checkPolicy(password);
    if (problem) throw httpError(400, 'VALIDATION_ERROR', problem);
    set.passwordHash = await hashPassword(password);
  } else {
    const admin = await resetTarget(inv, session);
    if (!password || Buffer.byteLength(password) > 72 || !(await verifyPassword(password, admin.passwordHash))) {
      return wrong(inv, session, 'Your password is not correct.');
    }
    set.passwordStamp = sha256(admin.passwordHash);
  }
  const secret = authenticator.generateSecret(20);
  const otpauthUrl = authenticator.keyuri(inv.email, 'Share-Ride Admin', secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 4, width: 232 });
  set.pendingSecret = encrypt(secret);
  const done = await AdminInvite.updateOne({ _id: inv._id, ...usable() }, { $set: set }, { session });
  if (!done.matchedCount) throw gone();
  return { data: { secret, otpauthUrl, qrDataUrl } };
}));

router.post('/:token/complete', step(async (body, inv, session, req) => {
  const code = String(body.code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw httpError(400, 'VALIDATION_ERROR', 'Enter a six-digit code.');
  const reset = inv.kind === 'reset_2fa';
  if (!inv.pendingSecret || (reset ? !inv.passwordStamp : !inv.passwordHash)) {
    throw httpError(400, 'VALIDATION_ERROR', 'Start again from the password step.');
  }
  const delta = authenticator.checkDelta(code, decrypt(inv.pendingSecret));
  if (delta == null) return wrong(inv, session, 'That code is not correct. Check your app and try again.');

  const admin = reset ? await resetTarget(inv, session) : null;
  if (reset && inv.passwordStamp !== sha256(admin.passwordHash)) throw gone();
  if (!reset && await Admin.exists({ email: inv.email }).session(session)) throw gone();

  const id = reset ? admin._id : new mongoose.Types.ObjectId();
  const actor = { id: String(id), name: admin?.name ?? inv.name, role: admin?.role ?? inv.role };
  await record(req, session, reset ? 'account.2fa_change' : 'admin.invite_accept', 'admin', id,
    reset ? { actor, reason: 'Set up again after a reset' } : { actor, after: { role: inv.role } });

  // Claim, audit and credential changes all commit together. There is no separate unclaim.
  const claim = await AdminInvite.updateOne(
    { _id: inv._id, ...usable(), pendingSecret: inv.pendingSecret },
    { $set: { usedAt: new Date() }, $unset: clearSetup }, { session }
  );
  if (!claim.matchedCount) throw gone();

  const { plain, hashed } = newBackupCodes();
  const twoFactor = {
    enabled: true, secret: inv.pendingSecret, backupCodes: hashed.map(hash => ({ hash })),
  };
  const lastTotpStep = Math.floor(Date.now() / 30000) + delta;
  if (reset) {
    const done = await Admin.updateOne(
      { _id: id, status: 'active', 'twoFactor.enabled': false, passwordHash: admin.passwordHash },
      {
        $set: { twoFactor, lastTotpStep, trustedDevices: [], failedAttempts: 0 },
        $unset: { lockedUntil: 1, challengeHash: 1, resetHash: 1, resetExpires: 1 },
      }, { session, runValidators: true }
    );
    if (!done.matchedCount) throw gone();
  } else {
    await Admin.create([{
      _id: id, email: inv.email, name: inv.name, role: inv.role, passwordHash: inv.passwordHash,
      passwordChangedAt: new Date(), twoFactor, lastTotpStep,
    }], { session });
  }
  return { data: { backupCodes: plain } };
}));
router.use(adminError);
export default router;
