import mongoose from 'mongoose';
import AdminInvite, { AccessLock } from './adminInvite.model.js';
import Admin from './admin.model.js';
import Session from '../auth/session.model.js';
import { auditLog } from '../../core/audit.js';
import { httpError } from '../../core/httpError.js';
import { randomToken, sha256 } from '../../core/tokens.js';
import { sendMail } from '../../core/mailer.js';

export const MAX_ATTEMPTS = 5;
export const INVITE_MS = 48 * 60 * 60 * 1000;
export const clearSetup = { passwordHash: 1, pendingSecret: 1, passwordStamp: 1 };
export const revokeLink = () => ({ $set: { revokedAt: new Date() }, $unset: clearSetup });
export const isPending = (inv, now = new Date()) =>
  !inv.usedAt && !inv.revokedAt && inv.expiresAt > now && inv.attempts < MAX_ATTEMPTS;

export async function record(req, session, action, targetType, targetId, details = {}) {
  const entry = await auditLog({
    req, action, targetType, targetId: String(targetId), ...details, session, strict: true,
  });
  if (!entry) throw httpError(503, 'AUDIT_UNAVAILABLE', 'The audit entry could not be saved.');
}

// Use a current database session on every write. No fallback to independent writes.
export async function transaction(work) {
  return mongoose.connection.transaction(work, {
    readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
  });
}

async function sendLink(to, kind, link) {
  const reset = kind === 'reset_2fa';
  const subject = reset ? 'Set up 2-step verification again' : 'Join Share-Ride Admin';
  const intro = reset
    ? 'A Super Admin reset your authenticator. Confirm your password and set up 2-step verification again.'
    : 'Choose your password and set up 2-step verification for Share-Ride Admin.';
  let timer;
  try {
    // A provider must reject on refusal. The deadline bounds time holding the policy lock.
    // A timeout cannot recall an email, but an aborted transaction leaves its token invalid.
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Mail timeout')), 8000);
    });
    const result = await Promise.race([
      sendMail({ to, subject, text: intro + '\n\nOpen this link within 48 hours.\n' + link +
        '\n\nIf you did not expect this message, contact your Super Admin.' }),
      timeout,
    ]);
    if (result === false || result?.rejected?.length || result?.accepted?.length === 0) {
      throw new Error('Mail refused');
    }
  } catch {
    throw httpError(503, 'MAIL_UNAVAILABLE', 'Could not send the link. No changes were saved. Try again.');
  } finally {
    clearTimeout(timer);
  }
}

// One invocation of this function represents one HTTP request. Mongoose can retry
// the transaction callback. Keep the same token and never send a second message on retry.
export async function adminChange(req, work) {
  if (!req.user?.sessionId) {
    throw httpError(403, 'SESSION_REQUIRED', 'Sign in with a Super Admin account to save changes.');
  }
  let issued;
  return transaction(async (session) => {
    await AccessLock.updateOne({ _id: 'policy' }, { $inc: { revision: 1 } }, { session, upsert: true });
    const actor = await Admin.exists({
      _id: req.user.id, status: 'active', role: 'super_admin', 'twoFactor.enabled': true,
    }).session(session);
    const now = new Date();
    const current = actor && await Session.exists({
      _id: req.user.sessionId, adminId: req.user.id, revokedAt: null,
      expiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now },
    }).session(session);
    if (!current) throw httpError(403, 'FORBIDDEN', 'A current Super Admin session is required.');

    // Call issue only as the final step. A failed mail call aborts all prior writes.
    async function issue(fields) {
      const dev = ['development', 'test'].includes(process.env.NODE_ENV);
      const base = process.env.CLIENT_URL || (dev ? 'http://localhost:5173' : '');
      let url;
      try {
        url = new URL('/accept-invite', base);
        if (url.protocol !== 'https:' && !(dev && url.protocol === 'http:')) throw new Error();
      } catch {
        throw httpError(503, 'CONFIG_ERROR', 'Check the backend CLIENT_URL setting.');
      }
      const recipient = JSON.stringify([fields.kind, fields.email, fields.role, fields.adminId]);
      if (issued && issued.recipient !== recipient) {
        throw httpError(409, 'CONFLICT', 'The recipient changed. Refresh the page.');
      }
      issued ??= { token: randomToken(), expiresAt: new Date(Date.now() + INVITE_MS), recipient };
      const [invite] = await AdminInvite.create([{
        ...fields, tokenHash: sha256(issued.token), expiresAt: issued.expiresAt,
        invitedBy: { id: req.user.id, name: req.user.name },
      }], { session });
      url.searchParams.set('token', issued.token);
      if (!issued.sent) {
        await sendLink(fields.email, fields.kind, url.href);
        issued.sent = true;
      }
      return { invite, devLink: dev ? url.href : undefined };
    }
    return work(session, issue);
  });
}

export function adminError(err, req, res, next) {
  if (err.status) return next(err);
  if (err.code === 11000) {
    return next(httpError(409, 'CONFLICT', 'Another change was saved first. Refresh and try again.'));
  }
  // Never log the URL, invitation token, request body or query filter.
  console.error('[admin accounts]', err.name, err.code);
  return next(httpError(503, 'ADMIN_UNAVAILABLE', 'Unable to confirm the change. Refresh and check the account.'));
}
