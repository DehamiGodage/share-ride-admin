/*
  TESTS FOR MY ACCOUNT (P25):  /admin/account/...      Run with:  npm test

  No real database is used. The Admin and Session models, the audit log, the sign-in check and the
  QR image maker are replaced with fakes, so we test OUR rules:
    - you only ever touch your own account and your own sessions
    - wrong current password -> 400 (never 401, which would sign the admin out in the browser)
    - changing the password signs out the OTHER devices only
    - a new authenticator is not active until a correct code is entered
    - secrets (hashes, the 2-step secret, backup codes) never appear in a response
*/
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import otplib from 'otplib';

const ME = '6650a1b2c3d4e5f601234567';
const SID = '6650a1b2c3d4e5f6012345aa';

vi.mock('../src/core/audit.js', () => ({ auditLog: vi.fn().mockResolvedValue({}) }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }));
// The real check needs tokens and a database; here every request is "signed in" as ME on session SID.
vi.mock('../src/core/auth.js', () => ({
  authenticate: (req, res, next) => { req.user = { id: ME, name: 'Dev', email: 'dev@shareride.lk', role: 'analyst', sessionId: SID }; next(); },
}));
vi.mock('../src/modules/admins/admin.model.js', () => ({
  default: { findOne: vi.fn(), updateOne: vi.fn().mockResolvedValue({}), findOneAndUpdate: vi.fn() },
}));
vi.mock('../src/modules/auth/session.model.js', () => ({
  default: { find: vi.fn(), updateOne: vi.fn(), updateMany: vi.fn().mockResolvedValue({}) },
}));

const { default: app } = await import('../src/app.js');
const { default: Admin } = await import('../src/modules/admins/admin.model.js');
const { default: Session } = await import('../src/modules/auth/session.model.js');
const { auditLog } = await import('../src/core/audit.js');
const { encrypt } = await import('../src/core/secretBox.js');
const { authenticator } = otplib;

const PASSWORD = 'correct-password-1';
const adminDoc = (extra = {}) => ({
  _id: ME, name: 'Dev Admin', email: 'dev@shareride.lk', role: 'analyst', lastLoginAt: new Date('2026-11-01'),
  passwordHash: bcrypt.hashSync(PASSWORD, 4),
  twoFactor: { enabled: true, backupCodes: [{ hash: 'a' }, { hash: 'b', usedAt: new Date() }] },
  ...extra,
});
const findOneReturns = (doc) => Admin.findOne.mockReturnValue({ select: vi.fn().mockResolvedValue(doc) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('ADMIN_2FA_KEY', 'a'.repeat(64));
  findOneReturns(adminDoc());
});

describe('GET /admin/account', () => {
  it('returns the profile in the shape P25 expects, without secrets', async () => {
    const res = await request(app).get('/admin/account');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: ME, name: 'Dev Admin', twoFactorEnabled: true, backupCodesRemaining: 1, timeZone: 'Asia/Colombo', language: 'en',
      alertPreferences: { sos: true, newApplications: true, reportsAssigned: true, systemAlerts: false },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|secret|"hash"/);
  });
  it('looks up only the signed-in admin', async () => {
    await request(app).get('/admin/account');
    expect(Admin.findOne).toHaveBeenCalledWith({ _id: ME, status: 'active' });
  });
});

describe('PATCH /admin/account', () => {
  it('saves a valid name and writes an audit entry', async () => {
    const res = await request(app).patch('/admin/account').send({ name: '  New Name ' });
    expect(res.status).toBe(200);
    expect(Admin.updateOne).toHaveBeenCalledWith({ _id: ME }, { $set: { name: 'New Name' } });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.update' }));
  });
  it('saves single alert preferences with dotted keys, leaving the others alone', async () => {
    await request(app).patch('/admin/account').send({ alertPreferences: { sos: false } });
    expect(Admin.updateOne).toHaveBeenCalledWith({ _id: ME }, { $set: { 'alertPreferences.sos': false } });
  });
  it.each([
    [{ name: 'A' }], [{ name: 'x'.repeat(81) }], [{ name: 5 }],
    [{ role: 'super_admin' }], [{ email: 'a@b.c' }],
    [{ alertPreferences: { sos: 'yes' } }], [{ alertPreferences: { hack: true } }],
    [{ timeZone: 'Mars/Base' }], [{ language: 'xx' }], [{}],
  ])('rejects %j', async (body) => {
    const res = await request(app).patch('/admin/account').send(body);
    expect(res.status).toBe(400);
    expect(Admin.updateOne).not.toHaveBeenCalled();
  });
});

describe('POST /admin/account/change-password', () => {
  const NEW = 'a-brand-new-password-9';
  it('changes the password and signs out the OTHER sessions only', async () => {
    const res = await request(app).post('/admin/account/change-password').send({ currentPassword: PASSWORD, newPassword: NEW });
    expect(res.status).toBe(200);
    const set = Admin.updateOne.mock.calls[0][1].$set;
    expect(await bcrypt.compare(NEW, set.passwordHash)).toBe(true);
    expect(Session.updateMany).toHaveBeenCalledWith(
      { adminId: ME, revokedAt: null, _id: { $ne: SID } }, expect.any(Object));
  });
  it('wrong current password: 400 (not 401), audited as a failure, nothing changed', async () => {
    const res = await request(app).post('/admin/account/change-password').send({ currentPassword: 'nope', newPassword: NEW });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Your current password is incorrect.');
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ result: 'failure' }));
    expect(Admin.updateOne).not.toHaveBeenCalled();
  });
  it('rejects a short password and an unchanged password', async () => {
    expect((await request(app).post('/admin/account/change-password').send({ currentPassword: PASSWORD, newPassword: 'short' })).status).toBe(400);
    expect((await request(app).post('/admin/account/change-password').send({ currentPassword: PASSWORD, newPassword: PASSWORD })).status).toBe(400);
    expect(Admin.updateOne).not.toHaveBeenCalled();
  });
});

describe('2-step setup', () => {
  it('setup: needs the password, keeps the secret as pending, returns a QR', async () => {
    const res = await request(app).post('/admin/account/2fa/setup').send({ currentPassword: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.qrDataUrl).toMatch(/^data:image/);
    expect(res.body.data.otpauthUrl).toContain('otpauth://totp/');
    const set = Admin.updateOne.mock.calls[0][1].$set;
    expect(set['twoFactor.pendingSecret']).toBeDefined();
    expect(set['twoFactor.pendingSecret']).not.toBe(res.body.data.secret); // stored encrypted
    expect(set).not.toHaveProperty('twoFactor.secret');                    // old authenticator still active
  });
  it('setup with a wrong password is refused', async () => {
    const res = await request(app).post('/admin/account/2fa/setup').send({ currentPassword: 'nope' });
    expect(res.status).toBe(400);
    expect(Admin.updateOne).not.toHaveBeenCalled();
  });
  it('confirm: a correct code activates the new secret and returns 10 backup codes once', async () => {
    const secret = authenticator.generateSecret();
    const pending = encrypt(secret);
    findOneReturns(adminDoc({ twoFactor: { enabled: true, pendingSecret: pending, pendingExpires: new Date(Date.now() + 60000) } }));
    Admin.findOneAndUpdate.mockResolvedValue({});
    const res = await request(app).post('/admin/account/2fa/confirm').send({ code: authenticator.generate(secret) });
    expect(res.status).toBe(200);
    expect(res.body.data.backupCodes).toHaveLength(10);
    expect(Admin.findOneAndUpdate.mock.calls[0][0]).toMatchObject({ 'twoFactor.pendingSecret': pending });
    expect(Admin.findOneAndUpdate.mock.calls[0][1].$set['twoFactor.secret']).toBe(pending);
  });
  it('confirm: a wrong code changes nothing', async () => {
    const pending = encrypt(authenticator.generateSecret());
    findOneReturns(adminDoc({ twoFactor: { enabled: true, pendingSecret: pending, pendingExpires: new Date(Date.now() + 60000) } }));
    const res = await request(app).post('/admin/account/2fa/confirm').send({ code: '000000' });
    expect([400]).toContain(res.status);
    expect(Admin.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('confirm: an expired or missing setup is refused', async () => {
    const res = await request(app).post('/admin/account/2fa/confirm').send({ code: '123456' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/expired/i);
  });
  it('backup-codes: needs the password and replaces all codes', async () => {
    expect((await request(app).post('/admin/account/2fa/backup-codes').send({ currentPassword: 'nope' })).status).toBe(400);
    const res = await request(app).post('/admin/account/2fa/backup-codes').send({ currentPassword: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.backupCodes).toHaveLength(10);
    expect(res.body.data.backupCodes[0]).toMatch(/^[a-f0-9]{4}(-[a-f0-9]{4}){3}$/);
    expect(Admin.updateOne.mock.calls[0][1].$set['twoFactor.backupCodes']).toHaveLength(10);
  });
});

describe('sessions', () => {
  it('lists my active sessions and marks the current one', async () => {
    const find = { sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([
      { _id: SID, userAgent: 'Chrome', ip: '1.1.1.1', createdAt: new Date(), lastSeenAt: new Date() },
      { _id: '6650a1b2c3d4e5f6012345bb', userAgent: 'Safari', ip: '2.2.2.2', createdAt: new Date(), lastSeenAt: new Date() },
    ]) };
    Session.find.mockReturnValue(find);
    const res = await request(app).get('/admin/account/sessions');
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => s.current)).toEqual([true, false]);
    expect(Session.find.mock.calls[0][0]).toMatchObject({ adminId: ME, revokedAt: null });
    expect(JSON.stringify(res.body)).not.toMatch(/refreshHash/);
  });
  it('signs out one of MY sessions (adminId is part of the filter)', async () => {
    Session.updateOne.mockResolvedValue({ matchedCount: 1 });
    const res = await request(app).delete('/admin/account/sessions/6650a1b2c3d4e5f6012345bb');
    expect(res.status).toBe(200);
    expect(Session.updateOne.mock.calls[0][0]).toMatchObject({ _id: '6650a1b2c3d4e5f6012345bb', adminId: ME });
  });
  it("someone else's or unknown session: 404", async () => {
    Session.updateOne.mockResolvedValue({ matchedCount: 0 });
    expect((await request(app).delete('/admin/account/sessions/6650a1b2c3d4e5f6012345cc')).status).toBe(404);
    expect((await request(app).delete('/admin/account/sessions/not-an-id')).status).toBe(404);
  });
});

describe('trusted devices', () => {
  const future = new Date(Date.now() + 86400e3);
  const past = new Date(Date.now() - 86400e3);

  it('lists only unexpired devices, without hashes', async () => {
    findOneReturns(adminDoc({ trustedDevices: [
      { _id: 'd1', hash: 'secret-a', expiresAt: future, userAgent: 'Chrome' },
      { _id: 'd2', hash: 'secret-b', expiresAt: past, userAgent: 'Old browser' },
    ] }));
    const res = await request(app).get('/admin/account/trusted-devices');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([{ id: 'd1', device: 'Chrome', expiresAt: future.toISOString() }]);
    expect(JSON.stringify(res.body)).not.toContain('secret-');
  });

  it('removes one device from MY record only, and audits it', async () => {
    Admin.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const res = await request(app).delete('/admin/account/trusted-devices/6650a1b2c3d4e5f6012345dd');
    expect(res.status).toBe(200);
    expect(Admin.updateOne).toHaveBeenCalledWith(
      { _id: ME }, { $pull: { trustedDevices: { _id: '6650a1b2c3d4e5f6012345dd' } } });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'account.trusted_device_revoke', after: { removed: 1 } }));
  });

  it('answers 404 for an unknown or invalid device id, and writes no audit entry', async () => {
    Admin.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect((await request(app).delete('/admin/account/trusted-devices/6650a1b2c3d4e5f6012345dd')).status).toBe(404);
    expect((await request(app).delete('/admin/account/trusted-devices/not-an-id')).status).toBe(404);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('forgets all of them and says how many', async () => {
    findOneReturns(adminDoc({ trustedDevices: [{ _id: 'd1', expiresAt: future }, { _id: 'd2', expiresAt: future }] }));
    const res = await request(app).delete('/admin/account/trusted-devices');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ ok: true, removed: 2 });
    expect(Admin.updateOne).toHaveBeenCalledWith({ _id: ME }, { $set: { trustedDevices: [] } });
  });
});
