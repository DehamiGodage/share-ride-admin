/*
  TESTS FOR THE ACCOUNT ACTIVITY TIMELINE

    GET /admin/users/:id/activity

  Run with:   npm test

  No real database: User.findById, AuditLog.find and AuditLog.countDocuments are replaced with fakes.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { User } from '../src/modules/users/users.model.js';
import AuditLog from '../src/modules/audit/audit.model.js';
import { toEvent } from '../src/modules/users/userActivity.routes.js';

const ID = '6650a1b2c3d4e5f601234567';
const user = { _id: ID, createdAt: new Date('2026-10-01T08:00:00Z') };

// Audit entries as they are stored, INCLUDING ip and userAgent, which must never be sent
const suspendEntry = {
  _id: 'a3', time: new Date('2026-11-20T10:00:00Z'), adminId: 'A1', adminName: 'Dev Admin', role: 'super_admin',
  action: 'user.suspend', result: 'success', reason: 'Repeated no-shows', targetType: 'user', targetId: ID,
  before: { status: 'active' }, after: { status: 'suspended', until: '2026-12-14T18:29:59.000Z', cancelUpcomingRequested: false },
  ip: '203.0.113.7', userAgent: 'Mozilla/5.0 secret-browser',
};
const revealEntry = {
  _id: 'a2', time: new Date('2026-11-10T10:00:00Z'), adminId: 'A2', adminName: 'Ops Admin', role: 'operations',
  action: 'user.reveal_contact', result: 'success', reason: 'Contacting the user about a complaint',
  after: { revealed: ['email', 'mobile'] }, ip: '203.0.113.8',
};
const reactivateEntry = {
  _id: 'a1', time: new Date('2026-11-05T10:00:00Z'), adminId: 'A1', adminName: 'Dev Admin', role: 'super_admin',
  action: 'user.reactivate', result: 'success', reason: 'Appeal accepted', after: { status: 'active' },
};

function fakeUser(result) {
  const chain = { select: vi.fn(), lean: vi.fn().mockResolvedValue(result) };
  chain.select.mockReturnValue(chain);
  vi.spyOn(User, 'findById').mockReturnValue(chain);
}

// Fake for AuditLog.find(...).select(...).sort(...).skip(...).limit(...).lean()
function fakeAudit(rows, total) {
  const chain = { select: vi.fn(), sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn().mockResolvedValue(rows) };
  ['select', 'sort', 'skip', 'limit'].forEach((m) => chain[m].mockReturnValue(chain));
  const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain);
  vi.spyOn(AuditLog, 'countDocuments').mockResolvedValue(total);
  return { chain, find };
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('toEvent', () => {
  it('labels the known actions and never includes ip or userAgent', () => {
    const e = toEvent(suspendEntry);
    expect(e).toMatchObject({
      label: 'Suspended until a set date', source: 'admin', reason: 'Repeated no-shows',
      until: '2026-12-14T18:29:59.000Z', by: { name: 'Dev Admin', role: 'super_admin' },
    });
    expect(toEvent(revealEntry).label).toBe('Contact details viewed (email, mobile number)');
    expect(toEvent(reactivateEntry).label).toBe('Reactivated');
    expect(toEvent({ ...suspendEntry, after: { until: 'permanent' } }).label).toBe('Suspended permanently');
    const all = JSON.stringify([suspendEntry, revealEntry].map(toEvent));
    expect(all).not.toContain('203.0.113');
    expect(all).not.toContain('secret-browser');
  });
});

describe('GET /admin/users/:id/activity', () => {
  it('lists this user\'s audit entries newest first, then "Account created"', async () => {
    fakeUser(user);
    const { chain, find } = fakeAudit([suspendEntry, revealEntry, reactivateEntry], 3);

    const res = await request(app).get(`/admin/users/${ID}/activity`);

    expect(res.status).toBe(200);
    // Only this user's entries, newest first, without ip / userAgent loaded
    expect(find).toHaveBeenCalledWith({ targetType: 'user', targetId: ID });
    expect(chain.sort).toHaveBeenCalledWith({ time: -1, _id: -1 });
    expect(chain.select.mock.calls[0][0]).not.toMatch(/ip|userAgent/);
    expect(res.body.data.map((e) => e.action)).toEqual([
      'user.suspend', 'user.reveal_contact', 'user.reactivate', 'account.created',
    ]);
    expect(res.body.meta).toEqual({ page: 1, limit: 25, total: 4 });
    expect(JSON.stringify(res.body)).not.toContain('203.0.113');
  });

  it('puts "Account created" only on the page that reaches the end', async () => {
    fakeUser(user);
    // 30 audit entries, 25 per page: page 1 is full of audit entries
    fakeAudit(Array.from({ length: 25 }, (_, i) => ({ ...reactivateEntry, _id: `x${i}` })), 30);
    const page1 = await request(app).get(`/admin/users/${ID}/activity`);
    expect(page1.body.data).toHaveLength(25);
    expect(page1.body.data.some((e) => e.action === 'account.created')).toBe(false);
    expect(page1.body.meta.total).toBe(31);

    vi.restoreAllMocks();
    fakeUser(user);
    // Page 2 has the last 5 audit entries, then "Account created"
    const { chain } = fakeAudit(Array.from({ length: 5 }, (_, i) => ({ ...reactivateEntry, _id: `y${i}` })), 30);
    const page2 = await request(app).get(`/admin/users/${ID}/activity?page=2`);
    expect(chain.skip).toHaveBeenCalledWith(25);
    expect(page2.body.data).toHaveLength(6);
    expect(page2.body.data.at(-1).action).toBe('account.created');
  });

  it('shows just "Account created" for a user with no admin actions', async () => {
    fakeUser(user);
    fakeAudit([], 0);
    const res = await request(app).get(`/admin/users/${ID}/activity`);
    expect(res.body.data).toEqual([expect.objectContaining({ action: 'account.created', by: null })]);
  });

  it('answers 404 for an unknown user and 400 for bad paging', async () => {
    fakeUser(null);
    expect((await request(app).get(`/admin/users/${ID}/activity`)).status).toBe(404);
    expect((await request(app).get(`/admin/users/${ID}/activity?limit=7`)).status).toBe(400);
    expect((await request(app).get(`/admin/users/${ID}/activity?page=2abc`)).status).toBe(400);
  });

  it('allows Safety (users:view) and refuses Analyst', async () => {
    fakeUser(user);
    fakeAudit([], 0);
    expect((await request(app).get(`/admin/users/${ID}/activity`).set('x-dev-role', 'safety')).status).toBe(200);
    expect((await request(app).get(`/admin/users/${ID}/activity`).set('x-dev-role', 'analyst')).status).toBe(403);
  });
});
