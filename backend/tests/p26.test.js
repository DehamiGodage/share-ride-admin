/*
  TESTS FOR SYSTEM PAGES (P26): GET /public/status and POST /admin/access-requests       Run with:  npm test

  No real database: the models are replaced by small in-memory stand-ins; the real app, real sign-in token check
  and real routes run over real HTTP. What these tests prove:
    - /public/status works with no sign-in and exposes ONLY enabled, message and returnAt
    - it follows the saved maintenance setting (after its 10-second memory is cleared) and shortens a long message
    - a bad saved date never breaks it
    - an access request needs a sign-in, checks its fields, and writes one "access.request" audit entry
    - an access request never changes any role
    - a server error gets an error ID that is in the log AND the response, and never leaks the internal message
*/
import { describe, it, beforeAll, afterAll, vi } from 'vitest';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
const { SystemSetting } = await import('../src/modules/system/system.models.js');
const { default: Admin } = await import('../src/modules/admins/admin.model.js');
const { default: Session } = await import('../src/modules/auth/session.model.js');
const { default: AuditLog } = await import('../src/modules/audit/audit.model.js');
const { clearStatusCache } = await import('../src/modules/system/public.routes.js');
const { signAccess } = await import('../src/core/tokens.js');
const { default: app } = await import('../src/app.js');
Object.defineProperty(mongoose.connection, 'readyState', { get: () => 1, configurable: true });

const oid = () => new mongoose.Types.ObjectId().toString();
const store = { maintenance: undefined, audit: [], failSetting: false, crashAdmin: false };
const q = (value) => ({ then: (a, b) => Promise.resolve(value).then(a, b), select() { return Promise.resolve(value); }, lean: async () => value });
SystemSetting.findOne = () => { if (store.failSetting) throw new Error('db down'); return q(store.maintenance ? { key: 'maintenance', value: store.maintenance, updatedBy: { name: 'Secret Admin' } } : null); };
const people = [];
const mkAdmin = (name, role) => { const d = { _id: oid(), name, email: `${name.toLowerCase()}@x.lk`, role, status: 'active', twoFactor: { enabled: true } }; people.push(d); return d; };
const ops = mkAdmin('Olga', 'operations');
Admin.findById = (id) => q(people.find((p) => String(p._id) === String(id)) ?? null);
Admin.findOne = (f) => {
  if (store.crashAdmin) throw new Error('secret internal detail: mongodb://user:pw@host'); // lets one test cause a real server error
  return q(people.find((p) => String(p._id) === String(f?._id)) ?? null); // used by the sign-in check
};
Session.findOneAndUpdate = async () => ({ _id: 'sess' });
AuditLog.create = async (e) => { store.audit.push(e); return e; };
const tok = (a) => signAccess({ _id: a._id, role: a.role, name: a.name, email: a.email }, 'sess');

describe('P26 system pages', () => {
  beforeAll(() => {
    vi.stubEnv('DEV_BYPASS_AUTH', 'false');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(48));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  let srv, base;
  beforeAll(async () => { srv = app.listen(0); base = `http://127.0.0.1:${srv.address().port}`; });
  afterAll(() => srv.close());
  const call = async (m, p, who, body) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tok(who)}` }) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
  let r;

  it('public status: works with no sign-in and shows only three fields', async () => {
    clearStatusCache();
    r = await call('GET', '/public/status'); assert.equal(r.status, 200);
    assert.deepEqual(r.body, { data: { maintenance: { enabled: false, message: '', returnAt: null } } });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    clearStatusCache();
    store.maintenance = { enabled: true, message: 'Upgrading the database', returnAt: '2026-12-21T09:00:00.000Z', secretField: 'x', updatedBy: 'Secret Admin' };
    r = await call('GET', '/public/status');
    assert.deepEqual(r.body.data.maintenance, { enabled: true, message: 'Upgrading the database', returnAt: '2026-12-21T09:00:00.000Z' });
    assert.ok(!JSON.stringify(r.body).includes('Secret'), 'nothing else leaks');
  });

  it('public status: remembers for 10 seconds, shortens long text, survives bad data', async () => {
    store.maintenance = { enabled: false, message: '', returnAt: null };
    r = await call('GET', '/public/status'); assert.equal(r.body.data.maintenance.enabled, true, 'still the remembered answer');
    clearStatusCache();
    r = await call('GET', '/public/status'); assert.equal(r.body.data.maintenance.enabled, false);
    clearStatusCache(); store.maintenance = { enabled: true, message: 'a'.repeat(900), returnAt: 'not a date' };
    r = await call('GET', '/public/status'); assert.equal(r.body.data.maintenance.message.length, 500); assert.equal(r.body.data.maintenance.returnAt, null);
    clearStatusCache(); store.maintenance = { enabled: 'yes' };
    r = await call('GET', '/public/status'); assert.equal(r.body.data.maintenance.enabled, false, 'only a real true turns it on');
    clearStatusCache(); store.failSetting = true;
    r = await call('GET', '/public/status'); assert.equal(r.status, 200); assert.equal(r.body.data.maintenance.enabled, false, 'a database error does not break the page');
    store.failSetting = false; clearStatusCache();
  });

  it('access request: needs sign-in and valid fields', async () => {
    r = await call('POST', '/admin/access-requests', null, { path: '/audit', area: 'audit_log' }); assert.equal(r.status, 401);
    for (const bad of [
      { path: 'audit', area: 'audit_log' }, { path: '//evil.com', area: 'audit_log' }, { path: '/audit', area: 'nope' },
      { path: '/audit', area: 'audit_log', level: 'root' }, { path: '/audit', area: 'audit_log', note: 'x'.repeat(301) },
      { path: '/' + 'a'.repeat(250), area: 'audit_log' }, { path: '/audit', area: ['audit_log'] }, {},
    ]) { r = await call('POST', '/admin/access-requests', ops, bad); assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 60)); }
    assert.equal(store.audit.length, 0);
  });

  it('access request: one audit entry, no role change', async () => {
    r = await call('POST', '/admin/access-requests', ops, { path: '/admins?tab=roles', area: 'admin_accounts', level: 'full', note: 'I need to invite a colleague' });
    assert.equal(r.status, 201); assert.deepEqual(r.body, { data: { ok: true } });
    assert.equal(store.audit.length, 1);
    const e = store.audit[0];
    assert.equal(e.action, 'access.request'); assert.equal(e.adminId, String(ops._id)); assert.equal(e.targetType, 'page'); assert.equal(e.targetId, '/admins');
    assert.equal(e.reason, 'I need to invite a colleague'); assert.deepEqual(e.after, { area: 'admin_accounts', level: 'full', currentRole: 'operations' });
    assert.equal(ops.role, 'operations');
    r = await call('POST', '/admin/access-requests', ops, { path: '/audit', area: 'audit_log' }); assert.equal(r.status, 201);
    assert.equal(store.audit[1].level ?? store.audit[1].after.level, 'view'); assert.equal(store.audit[1].reason, undefined);
  });

  it('server errors get an error ID: logged, sent to the browser, and no internal detail leaks', async () => {
    const logged = [];
    const original = console.error;
    console.error = (...a) => logged.push(a.map(String).join(' '));
    store.crashAdmin = true;
    try { r = await call('POST', '/auth/login', null, { email: 'olga@x.lk', password: 'whatever-long-password-1' }); } finally { console.error = original; store.crashAdmin = false; }
    assert.equal(r.status, 500);
    assert.match(r.body.error.errorId, /^ERR-[0-9A-F]{8}$/);
    assert.equal(r.body.error.message, 'Something went wrong on our side.');
    assert.ok(!JSON.stringify(r.body).includes('mongodb'), 'the internal message never reaches the browser');
    assert.ok(logged.some((l) => l.includes(r.body.error.errorId) && l.includes('POST /auth/login')), 'the same ID is in the server log');
    r = await call('POST', '/admin/access-requests', ops, { path: 'nope', area: 'audit_log' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.errorId, undefined, 'only server errors carry an ID');
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  });
});