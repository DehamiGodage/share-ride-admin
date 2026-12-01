/*
  TESTS FOR SUSPEND AND REACTIVATE

    POST /admin/users/:id/suspend      { reason, version, until?, cancelUpcoming?, notifyUser? }
    POST /admin/users/:id/reactivate   { reason, version }

  Run with:   npm test

  No real database: User.findById and User.findOneAndUpdate are replaced with fakes, and the
  audit log is a fake that remembers what would have been written.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';

// Replace the team's auditLog with a fake BEFORE the app loads
vi.mock('../src/core/audit.js', () => ({ auditLog: vi.fn().mockResolvedValue({}) }));

import app from '../src/app.js';
import { auditLog } from '../src/core/audit.js';
import { User } from '../src/modules/users/users.model.js';

const ID = '6650a1b2c3d4e5f601234567';
const DAY = 24 * 60 * 60 * 1000;

// A fake ACTIVE user (with a secret field that must never leak)
const active = {
  _id: ID,
  name: 'Kavindi Silva',
  email: 'kavindi.silva.2@example.com',
  mobile: '+94791007919',
  role: 'passenger',
  status: 'active',
  createdAt: new Date('2026-10-01T08:00:00Z'),
  version: 3,
  passwordHash: '$2b$12$secret',
};
const suspended = { ...active, status: 'suspended', suspendedUntil: null, suspensionReason: 'Repeated no-shows', version: 4 };

// Fake for User.findById(id).select(...).lean(): returns the given users one after another
function fakeFindById(...results) {
  const spy = vi.spyOn(User, 'findById');
  results.forEach((r) => {
    const chain = { select: vi.fn(), lean: vi.fn().mockResolvedValue(r) };
    chain.select.mockReturnValue(chain);
    spy.mockReturnValueOnce(chain);
  });
  return spy;
}

// Fake for User.findOneAndUpdate: answers with the given user (null = no match)
const fakeUpdate = (result) => vi.spyOn(User, 'findOneAndUpdate').mockResolvedValue(result);

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
  auditLog.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const suspend = (body, role) => {
  const r = request(app).post(`/admin/users/${ID}/suspend`);
  if (role) r.set('x-dev-role', role);
  return r.send(body);
};
const reactivate = (body, role) => {
  const r = request(app).post(`/admin/users/${ID}/reactivate`);
  if (role) r.set('x-dev-role', role);
  return r.send(body);
};

// ---------------------------------------------------------------- suspend
describe('POST /admin/users/:id/suspend', () => {
  it('suspends permanently, raises the version and writes the audit entry', async () => {
    fakeFindById(active);
    const update = fakeUpdate({ ...suspended, version: 4, suspensionReason: 'Repeated no-shows' });

    const res = await suspend({ reason: 'Repeated no-shows', version: 3 });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'suspended', suspendedUntil: null, version: 4, email: 'k***@example.com' });
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    // One database step: only matches if the version is still 3, then adds 1
    const [filter, change] = update.mock.calls[0];
    expect(filter).toEqual({ _id: ID, version: 3 });
    expect(change).toEqual({
      $set: { status: 'suspended', suspendedUntil: null, suspensionReason: 'Repeated no-shows' },
      $inc: { version: 1 },
    });

    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog.mock.calls[0][0]).toMatchObject({
      action: 'user.suspend',
      targetType: 'user',
      targetId: ID,
      reason: 'Repeated no-shows',
      before: { status: 'active' },
      after: { status: 'suspended', until: 'permanent', cancelUpcomingRequested: false, notifyUserRequested: false },
    });
  });

  it('records cancelUpcoming / notifyUser as REQUESTED, not as done (review)', async () => {
    fakeFindById(active);
    fakeUpdate(suspended);
    await suspend({ reason: 'Repeated no-shows', version: 3, cancelUpcoming: true, notifyUser: true });
    const { after } = auditLog.mock.calls[0][0];
    expect(after).toMatchObject({ cancelUpcomingRequested: true, notifyUserRequested: true });
    expect(after).not.toHaveProperty('cancelUpcoming');
    expect(after).not.toHaveProperty('notifyUser');
  });

  it('accepts only a full ISO date-time with a time zone for until (review)', async () => {
    const y = new Date().getUTCFullYear() + 1; // next year, so the dates are in the future
    // Accepted: Z, +05:30, without seconds, with milliseconds (all within 365 days)
    const soon = new Date(Date.now() + 10 * DAY);
    const day = soon.toISOString().slice(0, 10);
    for (const until of [`${day}T18:30:00Z`, `${day}T23:59:59+05:30`, `${day}T18:30Z`, `${day}T18:30:00.000Z`]) {
      fakeFindById(active);
      fakeUpdate(suspended);
      const res = await suspend({ reason: 'Repeated no-shows', version: 3, until });
      expect(res.status, until).toBe(200);
      vi.restoreAllMocks();
    }
    // Refused: no time, no zone, other formats, impossible dates, not text
    const find = vi.spyOn(User, 'findById');
    for (const until of [day, `${day}T18:30:00`, 'Dec 14 2026', '14/12/2026', `${y}-02-30T00:00:00Z`,
      `${y}-13-01T00:00:00Z`, `${day}T24:00:00Z`, `${day} 18:30:00Z`, 1797000000000]) {
      const res = await suspend({ reason: 'Repeated no-shows', version: 3, until });
      expect(res.status, String(until)).toBe(400);
      expect(res.body.error.message).toMatch(/full ISO date and time/);
    }
    expect(find).not.toHaveBeenCalled();
  });

  it('suspends until a date', async () => {
    const until = new Date(Date.now() + 14 * DAY).toISOString();
    fakeFindById(active);
    const update = fakeUpdate({ ...suspended, suspendedUntil: new Date(until) });
    const res = await suspend({ reason: 'Abusive messages', version: 3, until });
    expect(res.status).toBe(200);
    expect(update.mock.calls[0][1].$set.suspendedUntil).toEqual(new Date(until));
    expect(auditLog.mock.calls[0][0].after.until).toBe(until);
  });

  it('treats a missing version on an older user as 0', async () => {
    fakeFindById({ ...active, version: undefined });
    const update = fakeUpdate(suspended);
    await suspend({ reason: 'Repeated no-shows', version: 0 });
    expect(update.mock.calls[0][0]).toEqual({ _id: ID, version: { $in: [0, null] } });
  });

  it('answers 409 when someone else changed the user first (version mismatch)', async () => {
    // First load: version 3. After the failed update, the reload shows version 5.
    fakeFindById(active, { ...active, version: 5 });
    fakeUpdate(null);
    const res = await suspend({ reason: 'Repeated no-shows', version: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details.currentVersion).toBe(5);
    expect(auditLog).not.toHaveBeenCalled(); // nothing changed, nothing to record
  });

  it('answers 409 when the user is already suspended', async () => {
    fakeFindById(suspended);
    const update = fakeUpdate(null);
    const res = await suspend({ reason: 'Repeated no-shows', version: 4 });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/already suspended/);
    expect(update).not.toHaveBeenCalled();
  });

  it('allows suspending again after a temporary suspension has ended', async () => {
    fakeFindById({ ...suspended, suspendedUntil: new Date(Date.now() - DAY) });
    fakeUpdate(suspended);
    const res = await suspend({ reason: 'Repeated no-shows again', version: 4 });
    expect(res.status).toBe(200);
  });

  it('refuses bad requests before touching the database', async () => {
    const find = vi.spyOn(User, 'findById');
    const bad = [
      [{ version: 3 }, /reason/],                                        // no reason
      [{ reason: 'ok', version: 3 }, /at least 5/],                      // too short
      [{ reason: 'x'.repeat(501), version: 3 }, /at most 500/],          // too long
      [{ reason: 'Repeated no-shows' }, /version is required/],          // no version
      [{ reason: 'Repeated no-shows', version: '3' }, /version is required/], // version as text
      [{ reason: 'Repeated no-shows', version: 3, until: 'next week' }, /full ISO date and time/],
      [{ reason: 'Repeated no-shows', version: 3, until: new Date(Date.now() - DAY).toISOString() }, /future/],
      [{ reason: 'Repeated no-shows', version: 3, until: new Date(Date.now() + 400 * DAY).toISOString() }, /365 days/],
      [{ reason: 'Repeated no-shows', version: 3, notifyUser: 'yes' }, /true or false/],
    ];
    for (const [body, message] of bad) {
      const res = await suspend(body);
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(message);
    }
    expect(find).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown user', async () => {
    fakeFindById(null);
    const res = await suspend({ reason: 'Repeated no-shows', version: 3 });
    expect(res.status).toBe(404);
  });

  it('lets Safety suspend, but not Analyst', async () => {
    fakeFindById(active);
    fakeUpdate(suspended);
    expect((await suspend({ reason: 'Safety incident', version: 3 }, 'safety')).status).toBe(200);
    expect((await suspend({ reason: 'Safety incident', version: 3 }, 'analyst')).status).toBe(403);
  });
});

// ---------------------------------------------------------------- reactivate
describe('POST /admin/users/:id/reactivate', () => {
  it('reactivates, clears the suspension and writes the audit entry', async () => {
    fakeFindById(suspended);
    const update = fakeUpdate({ ...active, version: 5, suspendedUntil: null, suspensionReason: null });

    const res = await reactivate({ reason: 'Appeal accepted', version: 4 });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'active', suspensionReason: null, version: 5 });
    const [filter, change] = update.mock.calls[0];
    expect(filter).toEqual({ _id: ID, status: 'suspended', version: 4 });
    expect(change).toEqual({
      $set: { status: 'active', suspendedUntil: null, suspensionReason: null },
      $inc: { version: 1 },
    });
    expect(auditLog.mock.calls[0][0]).toMatchObject({
      action: 'user.reactivate',
      reason: 'Appeal accepted',
      before: { status: 'suspended', until: 'permanent' },
      after: { status: 'active' },
    });
  });

  it('answers 409 when the user is not suspended', async () => {
    fakeFindById(active);
    const res = await reactivate({ reason: 'Appeal accepted', version: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/not suspended/);
  });

  it('answers 409 on a version mismatch', async () => {
    fakeFindById(suspended, { ...suspended, version: 6 });
    fakeUpdate(null);
    const res = await reactivate({ reason: 'Appeal accepted', version: 4 });
    expect(res.status).toBe(409);
    expect(res.body.error.details.currentVersion).toBe(6);
  });

  it('requires a reason and a version', async () => {
    expect((await reactivate({ version: 4 })).status).toBe(400);
    expect((await reactivate({ reason: 'Appeal accepted' })).status).toBe(400);
  });

  it('refuses the Analyst role', async () => {
    expect((await reactivate({ reason: 'Appeal accepted', version: 4 }, 'analyst')).status).toBe(403);
  });
});