/*
  TESTS FOR THE USER DETAIL PAGE (P05)

    GET  /admin/users/:id          one user, masked
    POST /admin/users/:id/reveal   full contact details, only with permission + reason + audit entry
    GET  /admin/users/:id/notes    internal notes
    POST /admin/users/:id/notes    add a note

  Run with:   npm test

  Like users.test.js, no real database is used: database calls are replaced with fakes ("mocks").
  The audit log is also replaced with a fake, so we can check WHAT would be written to it.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

// Replace the team's auditLog with a fake BEFORE the app loads (vi.mock is moved to the top by Vitest).
// The fake remembers every call, so a test can check the audit entry.
vi.mock('../src/core/audit.js', () => ({ auditLog: vi.fn().mockResolvedValue({}) }));

import app from '../src/app.js';
import { auditLog } from '../src/core/audit.js';
import { User, USER_PUBLIC_FIELDS } from '../src/modules/users/users.model.js';
import { UserNote } from '../src/modules/users/userNote.model.js';

const ID = '6650a1b2c3d4e5f601234567'; // a valid-looking MongoDB id

// A fake user, INCLUDING a secret field that must never reach the browser
const record = {
  _id: ID,
  name: 'Kavindi Silva',
  email: 'kavindi.silva.2@example.com',
  mobile: '+94791007919',
  role: 'passenger',
  status: 'suspended',
  suspendedUntil: null,
  suspensionReason: 'Repeated no-shows',
  dateOfBirth: new Date('1999-04-12T00:00:00Z'),
  emailVerified: true,
  authProvider: 'local',
  createdAt: new Date('2026-10-01T08:00:00Z'),
  updatedAt: new Date('2026-11-20T08:00:00Z'),
  version: 3,
  passwordHash: '$2b$12$secret',
};

// Fake for User.findById(id).select(fields).lean(). Remembers which fields were asked for.
function fakeFindById(result) {
  const chain = { select: vi.fn(), lean: vi.fn().mockResolvedValue(result) };
  chain.select.mockReturnValue(chain);
  vi.spyOn(User, 'findById').mockReturnValue(chain);
  return chain;
}

// Before every test: test mode with the development sign-in skip (role changed with x-dev-role)
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
  auditLog.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ---------------------------------------------------------------- GET /admin/users/:id
describe('GET /admin/users/:id', () => {
  it('returns the user with email, mobile and date of birth masked', async () => {
    const chain = fakeFindById(record);
    const res = await request(app).get(`/admin/users/${ID}`);
    expect(res.status).toBe(200);
    // Only the safe field list was loaded from the database
    expect(chain.select).toHaveBeenCalledWith(USER_PUBLIC_FIELDS);
    expect(res.body.data).toMatchObject({
      id: ID,
      name: 'Kavindi Silva',
      email: 'k***@example.com',
      mobile: '+94 79 *** 7919',
      dateOfBirth: '**/**/****',
      status: 'suspended',
      suspensionReason: 'Repeated no-shows',
      version: 3,
    });
    // No secrets and no full values anywhere in the answer
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('passwordHash');
    expect(body).not.toContain('kavindi.silva');
    expect(body).not.toContain('1999');
  });

  it('answers 404 for an unknown user', async () => {
    fakeFindById(null);
    const res = await request(app).get(`/admin/users/${ID}`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('answers 404 (not a 500 crash) for an id that is not a MongoDB id', async () => {
    const spy = vi.spyOn(User, 'findById');
    const res = await request(app).get('/admin/users/abc');
    expect(res.status).toBe(404);
    expect(spy).not.toHaveBeenCalled(); // didn't even ask the database
  });

  it('refuses the Analyst role', async () => {
    const res = await request(app).get(`/admin/users/${ID}`).set('x-dev-role', 'analyst');
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------- POST /admin/users/:id/reveal
describe('POST /admin/users/:id/reveal', () => {
  const body = { fields: ['email', 'mobile', 'dateOfBirth'], reason: 'Calling about complaint 1042' };

  it('returns the full values and writes the audit entry first', async () => {
    const chain = fakeFindById(record);
    const res = await request(app).post(`/admin/users/${ID}/reveal`).send(body);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      email: 'kavindi.silva.2@example.com',
      mobile: '+94791007919',
      dateOfBirth: '1999-04-12',
    });
    // Only the contact fields were loaded (not the whole record)
    expect(chain.select).toHaveBeenCalledWith('email mobile dateOfBirth');
    // Browsers must not keep a copy
    expect(res.headers['cache-control']).toBe('no-store');
    // Audit entry: who, which user, why, WHICH fields. Never the values.
    expect(auditLog).toHaveBeenCalledTimes(1);
    const entry = auditLog.mock.calls[0][0];
    expect(entry).toMatchObject({
      action: 'user.reveal_contact',
      targetType: 'user',
      targetId: ID,
      reason: 'Calling about complaint 1042',
      after: { revealed: ['email', 'mobile', 'dateOfBirth'] },
      strict: true, // reveal must stop if the audit entry can't be saved
    });
    expect(JSON.stringify(entry.after)).not.toContain('example.com');
  });

  it('does not reveal anything if the audit entry cannot be saved', async () => {
    fakeFindById(record);
    auditLog.mockRejectedValueOnce(Object.assign(new Error('Cannot write the audit log'), { status: 503, code: 'AUDIT_UNAVAILABLE' }));
    const res = await request(app).post(`/admin/users/${ID}/reveal`).send(body);
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain('kavindi.silva');
  });

  it('requires a written reason', async () => {
    fakeFindById(record);
    const res = await request(app).post(`/admin/users/${ID}/reveal`).send({ fields: ['email'], reason: 'ok' });
    expect(res.status).toBe(400);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('refuses fields that are not on a user account (NIC is on the driver record)', async () => {
    const res = await request(app).post(`/admin/users/${ID}/reveal`).send({ fields: ['nic'], reason: 'Checking identity' });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/nic/);
  });

  it('refuses the Safety role (view and suspend only, no reveal)', async () => {
    const res = await request(app).post(`/admin/users/${ID}/reveal`).set('x-dev-role', 'safety').send(body);
    expect(res.status).toBe(403);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown user, without an audit entry', async () => {
    fakeFindById(null);
    const res = await request(app).post(`/admin/users/${ID}/reveal`).send(body);
    expect(res.status).toBe(404);
    expect(auditLog).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- notes
describe('notes', () => {
  it('lists notes newest first', async () => {
    fakeFindById({ _id: ID });
    const chain = { sort: vi.fn(), limit: vi.fn(), lean: vi.fn().mockResolvedValue([
      { _id: 'n2', text: 'Second', authorId: 'A1', authorName: 'Dev Admin', authorRole: 'super_admin', createdAt: new Date('2026-11-29') },
    ]) };
    chain.sort.mockReturnValue(chain);
    chain.limit.mockReturnValue(chain);
    vi.spyOn(UserNote, 'find').mockReturnValue(chain);

    const res = await request(app).get(`/admin/users/${ID}/notes`);
    expect(res.status).toBe(200);
    expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
    expect(res.body.data[0]).toMatchObject({ id: 'n2', text: 'Second', author: { name: 'Dev Admin' } });
  });

  it('adds a note with the signed-in admin as author (not from the request body)', async () => {
    fakeFindById({ _id: ID });
    const create = vi.spyOn(UserNote, 'create').mockImplementation(async (doc) => ({ _id: 'n3', createdAt: new Date(), ...doc }));

    const res = await request(app)
      .post(`/admin/users/${ID}/notes`)
      .send({ text: '  Called the user about the complaint  ', authorName: 'Someone Else' });

    expect(res.status).toBe(201);
    const saved = create.mock.calls[0][0];
    expect(saved.text).toBe('Called the user about the complaint'); // spaces trimmed
    expect(saved.authorName).not.toBe('Someone Else');               // body can't choose the author
    expect(saved.authorRole).toBe('super_admin');
  });

  it('refuses empty or too long notes', async () => {
    for (const text of ['', '   ', 'x'.repeat(1001)]) {
      const res = await request(app).post(`/admin/users/${ID}/notes`).send({ text });
      expect(res.status).toBe(400);
    }
  });

  it('lets Safety read notes but not add them', async () => {
    const res = await request(app).post(`/admin/users/${ID}/notes`).set('x-dev-role', 'safety').send({ text: 'Hello' });
    expect(res.status).toBe(403);
  });

  it('notes cannot be changed or deleted', async () => {
    // Query-style
    await expect(UserNote.deleteMany({})).rejects.toThrow(/append-only/);
    await expect(UserNote.updateOne({}, { text: 'x' })).rejects.toThrow(/append-only/);
    await expect(UserNote.findByIdAndDelete(ID)).rejects.toThrow(/append-only/);
    // Document-style, on a note that was loaded (review: append-only protection)
    const note = UserNote.hydrate({ _id: ID, userId: ID, text: 'Old note', authorId: 'A1', createdAt: new Date() });
    await expect(note.deleteOne()).rejects.toThrow(/append-only/);
    await expect(note.updateOne({ text: 'changed' })).rejects.toThrow(/append-only/);
    note.text = 'changed';
    await expect(note.save()).rejects.toThrow(/append-only/);
    // Many at once (review: bulkWrite)
    await expect(UserNote.bulkWrite([{ deleteOne: { filter: { _id: ID } } }])).rejects.toThrow(/append-only/);
  });
});