import mongoose from 'mongoose';
import AdminInvite from './adminInvite.model.js';
import { randomToken, sha256 } from '../../core/tokens.js';
import { sendMail } from '../../core/mailer.js';

export const INVITE_MS = 48 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 5;

const baseUrl = () => String(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

// Creates the row and sends the email. Returns the row and, in development and test only, the link (so it can be tested
// without a mail server; the stub mailer also prints it in the backend terminal).
export async function createAndSendInvite(fields) {
  const token = randomToken();
  const _id = fields._id || new mongoose.Types.ObjectId();
  const invite = await AdminInvite.create({ ...fields, _id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_MS) });
  const link = `${baseUrl()}/accept-invite?token=${token}`;
  const isInvite = fields.kind === 'invite';
  try {
    await sendMail({
      to: fields.email,
      subject: isInvite ? 'You are invited to the Share-Ride admin console' : 'Set up 2-step verification again',
      text: isInvite
        ? `Hello ${fields.name || ''},\n\nYou have been invited to the Share-Ride admin console. Open this link within 48 hours to choose a password and set up 2-step verification:\n\n${link}\n\nIf you did not expect this, ignore this email.`
        : `Hello ${fields.name || ''},\n\nA Super Admin reset your 2-step verification. Open this link within 48 hours, confirm your password and set up your authenticator again:\n\n${link}\n\nIf you did not expect this, tell a Super Admin.`,
    });
  } catch (err) {
    await AdminInvite.updateOne({ _id }, { $set: { revokedAt: new Date() } });
    throw err;
  }
  return { invite, devLink: ['development', 'test'].includes(process.env.NODE_ENV) ? link : undefined };
}

export const isPending = (inv, now = new Date()) => !inv.usedAt && !inv.revokedAt && inv.expiresAt > now;