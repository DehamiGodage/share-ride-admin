/*
  TESTS FOR SYSTEM HEALTH (P23):  /admin/system/...      Run with:  npm test

  No real database and no real services: the sign-in, the audit log and the alert and setting models are
  fakes, and global fetch (the call to each service's /health) is replaced, so each test controls what
  "the platform" looks like. What these tests prove:
    - roles: Safety cannot see the page, Operations and Analyst can view it, only Super Admin can change things
    - every real check is reported, and the parts that are not connected yet say "not_configured"
    - a down service opens an alert, a healthy one closes it
    - maintenance mode: validated, audited FIRST (strictly), then saved
    - nothing in the answer reveals a service address
*/
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';



const ME = '6650a1b2c3d4e5f601234567';
const authState = vi.hoisted(() => ({ role: 'super_admin' }));

vi.mock('../src/core/auth.js', () => ({
  authenticate: (req, res, next) => { req.user = { id: ME, name: 'Tester', role: authState.role }; next(); },
}));
vi.mock('../src/core/audit.js', () => ({ auditLog: vi.fn().mockResolvedValue({}) }));
vi.mock('../src/modules/system/system.models.js', () => ({
  SystemAlert: {
    updateOne: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({}),
    find: vi.fn(),
  },
  SystemSetting: { findOne: vi.fn(), findOneAndUpdate: vi.fn() },
}));

const { default: app } = await import('../src/app.js');
const { auditLog } = await import('../src/core/audit.js');
const { SystemAlert, SystemSetting } = await import('../src/modules/system/system.models.js');
const { parseServices } = await import('../src/modules/system/system.routes.js');
const { percentile } = await import('../src/modules/system/system.metrics.js');

const asDb = (connected) => {
  Object.defineProperty(mongoose.connection, 'readyState', { get: () => (connected ? 1 : 0), configurable: true });
  Object.defineProperty(mongoose.connection, 'db', {
    get: () => ({ admin: () => ({ ping: async () => ({ ok: 1 }) }) }), configurable: true,
  });
};
const findReturns = (rows) => SystemAlert.find.mockReturnValue({ sort: () => ({ limit: () => ({ lean: async () => rows }) }) });
const fakeFetch = (table) => vi.fn(async (url) => {
  const hit = table[url];
  if (!hit) throw Object.assign(new Error('refused'), { name: 'TypeError' });
  return { ok: hit.status < 400, status: hit.status, json: async () => hit.body };
});

beforeEach(() => {
  vi.clearAllMocks();
  authState.role = 'super_admin';
  asDb(true);
  findReturns([]);
  SystemSetting.findOne.mockReturnValue({ lean: async () => null });
  vi.stubEnv('HEALTH_SERVICES', 'Identity Service=http://id.test/health,Bookings=http://bk.test/health');
  vi.stubGlobal('fetch', fakeFetch({
    'http://id.test/health': { status: 200, body: { status: 'ok', version: '1.2.0', uptimeSeconds: 3700, instances: 2 } },
    'http://bk.test/health': { status: 500, body: {} },
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete mongoose.connection.readyState;
  delete mongoose.connection.db;
});

describe('helpers', () => {
  it('parseServices keeps only well-formed http(s) entries', () => {
    expect(parseServices('A=http://a.test/h, broken ,B=ftp://x,C=https://c.test/h')).toEqual([
      { name: 'A', url: 'http://a.test/h' }, { name: 'C', url: 'https://c.test/h' },
    ]);
    expect(parseServices('')).toEqual([]);
  });
  it('percentile picks the value 95% of requests are at or under', () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 95)).toBeNull();
  });
});

describe('GET /admin/system/health', () => {
  it('reports real checks, and says "not_configured" for what is not connected', async () => {
    await request(app).get('/health'); // warm-up: the metrics need one finished request to measure
    const res = await request(app).get('/admin/system/health');
    expect(res.status).toBe(200);
    const d = res.body.data;
    const by = Object.fromEntries(d.services.map((s) => [s.name, s]));
    expect(by['Identity Service']).toMatchObject({ status: 'ok', version: '1.2.0', instances: 2 });
    expect(by.Bookings.status).toBe('down');
    expect(by.Rides.status).toBe('not_configured');
    expect(by['Admin API'].status).toBe('ok');
    expect(d.dependencies.map((x) => [x.name, x.status])).toEqual([['MongoDB', 'ok'], ['Redis', 'not_configured'], ['Kafka', 'not_configured']]);
    expect(d.providers.every((p) => p.status === 'not_configured')).toBe(true);
    expect(d.jobs.every((p) => p.status === 'not_configured')).toBe(true);
    expect(d.summary.status).toBe('down');
    expect(d.targets.filter((t) => !t.measured)).toHaveLength(3);
  });

  it('never shows service addresses or raw errors to the browser', async () => {
    const res = await request(app).get('/admin/system/health');
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('bk.test');
    expect(body).not.toContain('refused');
  });

  it('opens an alert for a failing check and closes the alerts of healthy ones', async () => {
    await request(app).get('/admin/system/health');
    const opened = SystemAlert.updateOne.mock.calls.map((c) => c[0].key);
    expect(opened).toContain('service:bookings');
    expect(opened).not.toContain('service:identity-service');
    const closed = SystemAlert.updateMany.mock.calls[0][0].key.$in;
    expect(closed).toContain('service:identity-service');
    expect(closed).toContain('dependency:mongodb');
  });

  it('still answers when the database is down (MongoDB shows as down, no alerts are written)', async () => {
    asDb(false);
    const res = await request(app).get('/admin/system/health');
    expect(res.status).toBe(200);
    expect(res.body.data.dependencies[0]).toMatchObject({ name: 'MongoDB', status: 'down' });
    expect(SystemAlert.updateOne).not.toHaveBeenCalled();
  });

  it('Safety: 403. Operations and Analyst: allowed to view', async () => {
    authState.role = 'safety';
    expect((await request(app).get('/admin/system/health')).status).toBe(403);
    for (const role of ['operations', 'analyst']) {
      authState.role = role;
      expect((await request(app).get('/admin/system/health')).status).toBe(200);
    }
  });
});

describe('PATCH /admin/system/maintenance', () => {
  const soon = () => new Date(Date.now() + 3600e3).toISOString();

  it('turns it on: audits first (strict), then saves', async () => {
    SystemSetting.findOneAndUpdate.mockResolvedValue({ value: { enabled: true, message: 'Back soon', returnAt: new Date(soon()) }, updatedAt: new Date() });
    const res = await request(app).patch('/admin/system/maintenance')
      .send({ enabled: true, message: ' Back soon ', returnAt: soon(), reason: 'Planned database upgrade' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ enabled: true, message: 'Back soon' });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'config.update', targetType: 'setting', targetId: 'maintenance', reason: 'Planned database upgrade', strict: true,
    }));
    // the audit entry was written BEFORE the setting was saved
    expect(auditLog.mock.invocationCallOrder[0]).toBeLessThan(SystemSetting.findOneAndUpdate.mock.invocationCallOrder[0]);
  });

  it('does NOT change anything when the audit entry cannot be saved', async () => {
    auditLog.mockRejectedValueOnce(Object.assign(new Error('audit down'), { status: 503, code: 'AUDIT_UNAVAILABLE' }));
    const res = await request(app).patch('/admin/system/maintenance').send({ enabled: false, reason: 'Maintenance finished' });
    expect(res.status).toBe(503);
    expect(SystemSetting.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [{ enabled: 'yes', reason: 'testing it' }],
    [{ enabled: true, message: 'm', reason: 'x' }],                                   // reason too short
    [{ enabled: true, reason: 'testing it' }],                                        // no message
    [{ enabled: true, message: 'x'.repeat(201), reason: 'testing it' }],              // message too long
    [{ enabled: true, message: 'm', reason: 'testing it', returnAt: 'tomorrow' }],    // not a date
    [{ enabled: true, message: 'm', reason: 'testing it', returnAt: '2020-01-01T00:00:00Z' }], // in the past
  ])('refuses %j', async (body) => {
    const res = await request(app).patch('/admin/system/maintenance').send(body);
    expect(res.status).toBe(400);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('only Super Admin may change it', async () => {
    for (const role of ['operations', 'analyst', 'safety']) {
      authState.role = role;
      expect((await request(app).patch('/admin/system/maintenance').send({ enabled: false, reason: 'testing it' })).status).toBe(403);
    }
  });
});

describe('POST /admin/system/alerts/:id/ack', () => {
  const ID = '6650a1b2c3d4e5f6012345aa';
  it('acknowledges an open alert and audits it', async () => {
    SystemAlert.updateOne.mockResolvedValue({ matchedCount: 1 });
    const res = await request(app).post(`/admin/system/alerts/${ID}/ack`);
    expect(res.status).toBe(200);
    expect(SystemAlert.updateOne.mock.calls[0][0]).toMatchObject({ _id: ID, open: true, acknowledgedAt: null });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'system.alert_ack', targetId: ID }));
  });
  it('404 for an unknown, resolved or already acknowledged alert, and for a bad id (no audit entry)', async () => {
    SystemAlert.updateOne.mockResolvedValue({ matchedCount: 0 });
    expect((await request(app).post(`/admin/system/alerts/${ID}/ack`)).status).toBe(404);
    expect((await request(app).post('/admin/system/alerts/abc/ack')).status).toBe(404);
    expect(auditLog).not.toHaveBeenCalled();
  });
  it('only Super Admin may acknowledge', async () => {
    authState.role = 'operations';
    expect((await request(app).post(`/admin/system/alerts/${ID}/ack`)).status).toBe(403);
  });
});