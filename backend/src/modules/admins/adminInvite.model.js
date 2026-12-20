import mongoose from 'mongoose';

/*
  One row per emailed link. Two kinds:
    invite     a new admin: they choose a password and set up their authenticator, then the Admin account is created
    reset_2fa  an existing admin whose 2-step was reset: they confirm their password and set up a new authenticator
  The link token is stored only as a hash, like a refresh token.
*/
const inviteSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['invite', 'reset_2fa'], required: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    name: String,
    role: { type: String, enum: ['super_admin', 'operations', 'safety', 'analyst'] }, // invite only
    adminId: String,                                    // reset_2fa only
    tokenHash: { type: String, required: true, unique: true, select: false },
    expiresAt: { type: Date, required: true },          // 48 hours after it was sent
    usedAt: Date,
    revokedAt: Date,
    invitedBy: { id: String, name: String },
    passwordHash: { type: String, select: false },      // invite: the password chosen at "start", kept until "complete"
    pendingSecret: { type: String, select: false },     // encrypted authenticator secret, not active until a code is confirmed
    passwordStamp: { type: String, select: false }, // Detect password changes during a reset.
    attempts: { type: Number, default: 0 },             // wrong passwords / codes. At 5 the link stops working.
  },
  { collection: 'admin_invites', timestamps: true }
);
inviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 86400 }); // MongoDB removes a row a week after it expired

export default mongoose.models.AdminInvite || mongoose.model('AdminInvite', inviteSchema);

// Transactions that may affect two different Super Admins must write the
// same document before counting accounts. Otherwise both could pass the count.
const lockSchema = new mongoose.Schema(
  { _id: String, revision: Number },
  { collection: 'admin_access_locks', versionKey: false }
);
export const AccessLock = mongoose.models.AdminAccessLock || mongoose.model('AdminAccessLock', lockSchema);
