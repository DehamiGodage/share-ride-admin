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
import { MAX_ATTEMPTS } from './invite.shared.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { sha256, newBackupCodes } from '../../core/tokens.js';
import { encrypt, decrypt } from '../../core/secretBox.js';
import { hashPassword, verifyPassword, checkPolicy } from '../../core/passwords.js';

const { authenticator } = otplib;
authenticator.options = { window: 1 };

const router = express.Router();
router.use(rateLimit({
  windowMs: 15 * 60000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
}));

const gone = () => httpError(410, 'INVITE_INVALID', 'This link is not valid any more. Ask a Super Admin for a new one.');

async function loadInvite(token, select = '') {
  if (!/^[a-f0-9]{64}$/.test(String(token))) throw gone();
  const inv = await AdminInvite.findOne({ tokenHash: sha256(token) }).select(select);
  const now = new Date();
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt <= now || inv.attempts >= MAX_ATTEMPTS) throw gone();
  return inv;
}

const wrong = (inv) => AdminInvite.updateOne({ _id: inv._id }, { $inc: { attempts: 1 } });

router.get('/:token', async (req, res) => {
  const inv = await loadInvite(req.params.token);
  res.json({ data: { kind: inv.kind, email: inv.email, name: inv.name ?? null, role: inv.role ?? null } });
});

router.post('/:token/start', async (req, res) => {
  const inv = await loadInvite(req.params.token);
  const password = typeof (req.body ?? {}).password === 'string' ? req.body.password : '';
  const set = {};

  if (inv.kind === 'invite') {
    const problem = checkPolicy(password);
    if (problem) throw httpError(400, 'VALIDATION_ERROR', problem);
    set.passwordHash = await hashPassword(password);
  } else {
    const admin = await Admin.findOne({ _id: inv.adminId, status: 'active' }).select('+passwordHash');
    if (!admin) throw gone();
    if (!(await verifyPassword(password, admin.passwordHash))) {
      await wrong(inv);
      throw httpError(400, 'VALIDATION_ERROR', 'Your password is not correct.');
    }
  }

  const secret = authenticator.generateSecret();
  set.pendingSecret = encrypt(secret);
  await AdminInvite.updateOne({ _id: inv._id }, { $set: set });

  const otpauthUrl = authenticator.keyuri(inv.email, 'Share-Ride Admin', secret);
  const { default: QRCode } = await import('qrcode');
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 180 });
  res.json({ data: { secret, otpauthUrl, qrDataUrl } });
});

router.post('/:token/complete', async (req, res) => {
  const code = String((req.body ?? {}).code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw httpError(400, 'VALIDATION_ERROR', 'Enter the 6-digit code from your app.');

  const inv = await loadInvite(req.params.token, '+pendingSecret +passwordHash');
  if (!inv.pendingSecret || (inv.kind === 'invite' && !inv.passwordHash)) throw httpError(400, 'VALIDATION_ERROR', 'Start again from the first step.');

  const delta = authenticator.checkDelta(code, decrypt(inv.pendingSecret));
  if (delta === null) {
    await wrong(inv);
    throw httpError(400, 'VALIDATION_ERROR', 'That code is not correct. Check your app and try again.');
  }

  // Claim the link. Only one request can win, so a second tab or a double click cannot create two accounts.
  const claimed = await AdminInvite.findOneAndUpdate(
    { _id: inv._id, usedAt: null, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } }
  );
  if (!claimed) throw gone();
  const unclaim = () => AdminInvite.updateOne({ _id: inv._id }, { $unset: { usedAt: 1 } });

  const { plain, hashed } = newBackupCodes();
  const twoFactor = { enabled: true, secret: inv.pendingSecret, backupCodes: hashed.map((hash) => ({ hash })) };
  const lastTotpStep = Math.floor(Date.now() / 30000) + delta; // this code cannot be replayed to sign in

  try {
    if (inv.kind === 'invite') {
      const admin = await Admin.create({
        email: inv.email, name: inv.name, role: inv.role, passwordHash: inv.passwordHash,
        passwordChangedAt: new Date(), twoFactor, lastTotpStep,
      });
      await auditLog({ req, actor: { id: String(admin._id), name: admin.name, role: admin.role }, action: 'admin.invite_accept', targetType: 'admin', targetId: String(admin._id), after: { role: admin.role } });
    } else {
      const done = await Admin.updateOne(
        { _id: inv.adminId, status: 'active' },
        { $set: { 'twoFactor.enabled': true, 'twoFactor.secret': inv.pendingSecret, 'twoFactor.backupCodes': twoFactor.backupCodes, lastTotpStep, trustedDevices: [], failedAttempts: 0 }, $unset: { lockedUntil: 1 } }
      );
      if (!done.matchedCount) throw gone();
      const admin = await Admin.findById(inv.adminId);
      await auditLog({ req, actor: { id: inv.adminId, name: admin?.name, role: admin?.role }, action: 'account.2fa_change', targetType: 'admin', targetId: inv.adminId, reason: 'Set up again after a reset' });
    }
  } catch (err) {
    await unclaim();
    if (err?.code === 11000) throw httpError(409, 'ALREADY_EXISTS', 'An admin with this email already exists.');
    throw err;
  }

  res.json({ data: { backupCodes: plain } });
});

export default router;