/*
  TESTS FOR ADMIN ACCOUNTS (P24):  /admin/admins/...  and the emailed links  /auth/invite/...      Run with:  npm test

  No real database: the Admin, invite, session and audit models are replaced by a small in-memory store, but the
  real app, the real sign-in token check, the real permission check and the real routes run over real HTTP.
  What these tests prove:
    - only a Super Admin can use the page, and nobody can change, deactivate, sign out or reset themselves
    - at least two active Super Admins always remain
    - the audit entry is written FIRST: when it cannot be saved, nothing changes
    - invites: 48-hour link, the token is never stored, one use only (even with a double click),
      five wrong codes cancel it, a resend cancels the old link, expired and revoked links are refused
    - a reset 2-step switches 2-step off until the admin sets it up again from the emailed link
    - no password, secret or code ever reaches the audit log
*/
import { describe, it, beforeAll, afterAll, vi } from 'vitest';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import otplib from 'otplib';
const { authenticator } = otplib;
const { default: Admin } = await import('../src/modules/admins/admin.model.js');
vi.mock('../src/core/mailer.js', () => ({ sendMail: vi.fn() }));
const { sendMail } = await import('../src/core/mailer.js');
const { default: AdminInvite, AccessLock } = await import('../src/modules/admins/adminInvite.model.js');
const { default: Session } = await import('../src/modules/auth/session.model.js');
const { default: AuditLog } = await import('../src/modules/audit/audit.model.js');
const { signAccess } = await import('../src/core/tokens.js');
const { hashPassword } = await import('../src/core/passwords.js');
const { default: app } = await import('../src/app.js');
Object.defineProperty(mongoose.connection, 'readyState', { get: () => 1, configurable: true });


// ---- tiny in-memory "database": the model methods are replaced, so no MongoDB is needed ----
const oid = () => new mongoose.Types.ObjectId().toString();
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
const setp = (o, p, v) => { const ks = p.split('.'); let x = o; ks.slice(0, -1).forEach((k) => { x[k] = x[k] ?? {}; x = x[k]; }); x[ks.at(-1)] = v; };
const delp = (o, p) => { const ks = p.split('.'); let x = o; for (const k of ks.slice(0, -1)) { x = x?.[k]; if (!x) return; } delete x[ks.at(-1)]; };
const eq = (a, b) => String(a) === String(b);
function match(doc, f) {
  return Object.entries(f).every(([k, c]) => {
    const v = get(doc, k);
    if (c === null) return v == null;
    if (c && typeof c === 'object' && !(c instanceof Date) && !(c instanceof mongoose.Types.ObjectId)) {
      if ('$lt' in c) return v != null && v < c.$lt;
      if ('$ne' in c) return !eq(v, c.$ne);
      if ('$gt' in c) return v != null && v > c.$gt;
      return true;
    }
    return eq(v, c);
  });
}
function apply(doc, u) {
  for (const [k, v] of Object.entries(u.$set || {})) setp(doc, k, v);
  for (const k of Object.keys(u.$unset || {})) delp(doc, k);
  for (const [k, v] of Object.entries(u.$inc || {})) setp(doc, k, (get(doc, k) || 0) + v);
}
const store = { admins: [], invites: [], audit: [], sessionsRevoked: [], failAudit: false, mails: 0 };
const mk = (o) => { const d = { ...o }; Object.defineProperty(d, 'toObject', { value: () => JSON.parse(JSON.stringify(d)), enumerable: false }); return d; };
// A copy-on-write transaction double. Serialize only in this in-memory test store.
// This verifies session propagation and rollback paths. Run the Atlas concurrency
// check in README.md to verify the deployed database's write conflicts.
let active;
let queue = Promise.resolve();
let retryOnce = false;
let failAccountWrite = false;
const flags = { lockWrites: 0 };
const clone = o => structuredClone(o);
function check(session) {
  assert.ok(active && active === session, 'A database write was made without its transaction session');
}
function snapshot() {
  return {
    admins: clone(store.admins), invites: clone(store.invites),
    audit: clone(store.audit), sessionsRevoked: [...store.sessionsRevoked],
  };
}
function restore(snap) {
  // Keep the original references to the fake accounts used by the existing tests.
  for (const name of ['admins', 'invites']) {
    store[name].length = snap[name].length;
    snap[name].forEach((row, i) => {
      const target = store[name][i];
      for (const key of Object.keys(target)) delete target[key];
      Object.assign(target, row);
    });
  }
  store.audit = snap.audit;
  store.sessionsRevoked = snap.sessionsRevoked;
}
mongoose.connection.transaction = async work => {
  const previous = queue;
  let release;
  queue = new Promise(resolve => { release = resolve; });
  await previous;
  const before = snapshot();
  try {
    active = {};
    const result = await work(active);
    if (!retryOnce) return result;
    retryOnce = false;
    restore(before);
    active = {};
    return await work(active);
  } catch (e) {
    restore(before);
    throw e;
  } finally {
    active = undefined;
    release();
  }
};
const q = value => ({
  then: (a, b) => Promise.resolve(value).then(a, b),
  select() { return this; }, sort() { return this; }, limit() { return this; },
  session(s) { check(s); return this; },
  lean: async () => clone(value),
});
const findOne = (rows, filter) => q(clone(rows.find(row => match(row, filter)) ?? null));
const update = rows => async (filter, changes, options) => {
  check(options?.session);
  if (rows === store.admins && failAccountWrite) throw new Error('Simulated account write failure');
  const row = rows.find(x => match(x, filter));
  if (row) apply(row, changes);
  return { matchedCount: row ? 1 : 0, modifiedCount: row ? 1 : 0 };
};
const insert = rows => async ([doc], { session }) => {
  check(session);
  const row = mk({ status: 'active', attempts: 0, ...doc, _id: String(doc._id || oid()), createdAt: new Date() });
  rows.push(row);
  return [clone(row)];
};
Admin.find = (f = {}) => q(store.admins.filter(d => match(d, f)));
Admin.findById = id => findOne(store.admins, { _id: id });
Admin.findOne = f => findOne(store.admins, f);
Admin.exists = f => q(store.admins.some(d => match(d, f)) ? { _id: 1 } : null);
Admin.countDocuments = f => q(store.admins.filter(d => match(d, f)).length);
Admin.updateOne = update(store.admins);
Admin.create = insert(store.admins);
AdminInvite.find = (f = {}) => q(store.invites.filter(d => match(d, f)));
AdminInvite.findOne = f => findOne(store.invites, f);
AdminInvite.create = insert(store.invites);
AdminInvite.updateOne = update(store.invites);
AdminInvite.updateMany = async (f, u, { session }) => {
  check(session);
  const rows = store.invites.filter(d => match(d, f));
  rows.forEach(d => apply(d, u));
  return { modifiedCount: rows.length };
};
AccessLock.updateOne = async (f, u, options) => {
  check(options?.session);
  assert.equal(f._id, 'policy');
  assert.equal(u.$inc.revision, 1);
  flags.lockWrites++;
};
Session.exists = f => q(f._id === 'sess' ? { _id: f._id } : null);
Session.updateMany = async (f, u, { session }) => {
  check(session);
  store.sessionsRevoked.push(f.adminId);
  return { modifiedCount: 2 };
};
Session.findOneAndUpdate = async () => ({ _id: 'sess' });
AuditLog.create = async ([entry], { session }) => {
  check(session);
  if (store.failAudit) throw new Error('db down');
  store.audit.push(entry);
  return [entry];
};
function wrongCode(secret) {
  let i = 0;
  while (authenticator.clone({ window: 1 }).check(String(i).padStart(6, '0'), secret)) i++;
  return String(i).padStart(6, '0');
}
// ---- people ----
const pw = await hashPassword('Correct-horse-battery-1');
const mkAdmin = (name, role, extra = {}) => { const d = mk({ _id: oid(), name, email: `${name.toLowerCase()}@x.lk`, role, status: 'active', passwordHash: pw, twoFactor: { enabled: true, secret: 'S', backupCodes: [{ hash: 'h' }] }, createdAt: new Date(), ...extra }); store.admins.push(d); return d; };
const A = mkAdmin('Alice', 'super_admin'), B = mkAdmin('Bob', 'super_admin'), C = mkAdmin('Carol', 'operations');
const tok = (a) => signAccess({ _id: a._id, role: a.role, name: a.name, email: a.email }, 'sess');


describe('P24 admin accounts', () => {
  beforeAll(() => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DEV_BYPASS_AUTH', 'false');
    vi.stubEnv('JWT_SECRET', 'x'.repeat(48));
    vi.stubEnv('ADMIN_2FA_KEY', 'ab'.repeat(32));
    vi.stubEnv('CLIENT_URL', 'http://localhost:5173');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  let r, p, e, secret, D, inviteId, inviteTok;
  const R = 'Quarterly access review';
  let srv, base;
  beforeAll(async () => { srv = app.listen(0); base = `http://127.0.0.1:${srv.address().port}`; });
  afterAll(() => srv.close());
  const call = async (m, p, who, body) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tok(who)}` }) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

  it('only a Super Admin can use the page', async () => {
    // 1. only Super Admin
    r = await call('GET', '/admin/admins', C); assert.equal(r.status, 403);
    r = await call('GET', '/admin/admins', A); assert.equal(r.status, 200); assert.equal(r.body.data.length, 3); assert.equal(r.body.meta.activeSuperAdmins, 2);
    assert.ok(!JSON.stringify(r.body).includes('passwordHash'));
    r = await call('GET', '/admin/admins/roles', A); assert.equal(r.body.data.length, 4);
  });

  it('nobody can change their own account here', async () => {
    // 2. self rules
    for (const [m, p, b] of [['PATCH', `/${A._id}/role`, { role: 'analyst', reason: R }], ['POST', `/${A._id}/deactivate`, { reason: R }], ['POST', `/${A._id}/force-signout`, { reason: R }], ['POST', `/${A._id}/reset-2fa`, { reason: R }]]) {
      r = await call(m, `/admin/admins${p}`, A, b); assert.equal(r.status, 403, p); assert.equal(r.body.error.code, 'SELF_CHANGE_NOT_ALLOWED');
    }
    assert.equal(store.audit.length, 0);
  });

  it('at least two active Super Admins always remain', async () => {
    // 3. at least two Super Admins
    r = await call('PATCH', `/admin/admins/${B._id}/role`, A, { role: 'analyst', reason: R }); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'MIN_SUPER_ADMINS');
    r = await call('POST', `/admin/admins/${B._id}/deactivate`, A, { reason: R }); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'MIN_SUPER_ADMINS');
    assert.equal(B.role, 'super_admin'); assert.equal(B.status, 'active'); assert.equal(store.audit.length, 0);
  });

  it('role change: validation, audit first, and the result', async () => {
    // 4. role change: validation, audit first, result
    r = await call('PATCH', `/admin/admins/${C._id}/role`, A, { role: 'wizard', reason: R }); assert.equal(r.status, 400);
    r = await call('PATCH', `/admin/admins/${C._id}/role`, A, { role: 'analyst', reason: 'x' }); assert.equal(r.status, 400);
    r = await call('PATCH', `/admin/admins/${C._id}/role`, A, { role: 'operations', reason: R }); assert.equal(r.status, 400); // same role
    r = await call('PATCH', `/admin/admins/not-an-id/role`, A, { role: 'analyst', reason: R }); assert.equal(r.status, 404);
    store.failAudit = true; r = await call('PATCH', `/admin/admins/${C._id}/role`, A, { role: 'analyst', reason: R }); store.failAudit = false;
    assert.equal(r.status, 503); assert.equal(C.role, 'operations', 'nothing changes when the audit entry cannot be saved');
    r = await call('PATCH', `/admin/admins/${C._id}/role`, A, { role: 'analyst', reason: R }); assert.equal(r.status, 200); assert.equal(C.role, 'analyst');
    e = store.audit.at(-1); assert.equal(e.action, 'role.change'); assert.deepEqual(e.before, { role: 'operations' }); assert.deepEqual(e.after, { role: 'analyst' }); assert.equal(e.reason, R);
    // a Super Admin can be demoted once a third exists
    D = mkAdmin('Dan', 'super_admin');
    r = await call('PATCH', `/admin/admins/${D._id}/role`, A, { role: 'safety', reason: R }); assert.equal(r.status, 200); assert.equal(D.role, 'safety');
  });

  it('deactivate, reactivate and force sign-out', async () => {
    // 5. deactivate, reactivate, force sign-out
    r = await call('POST', `/admin/admins/${C._id}/deactivate`, A, { reason: R }); assert.equal(r.status, 200); assert.equal(C.status, 'deactivated'); assert.ok(store.sessionsRevoked.includes(String(C._id)));
    r = await call('POST', `/admin/admins/${C._id}/deactivate`, A, { reason: R }); assert.equal(r.status, 409);
    r = await call('POST', `/admin/admins/${C._id}/reset-2fa`, A, { reason: R }); assert.equal(r.status, 409); // reactivate first
    r = await call('POST', `/admin/admins/${C._id}/reactivate`, A, { reason: R }); assert.equal(r.status, 200); assert.equal(C.status, 'active');
    store.sessionsRevoked.length = 0; r = await call('POST', `/admin/admins/${D._id}/force-signout`, A, { reason: R }); assert.equal(r.status, 200); assert.deepEqual(store.sessionsRevoked, [String(D._id)]);
  });

  it('reset 2-step: 2-step goes off, then the emailed link sets it up again', async () => {
    // 6. reset 2-step -> emailed link -> set up again
    r = await call('POST', `/admin/admins/${C._id}/reset-2fa`, A, { reason: R }); assert.equal(r.status, 200);
    assert.equal(C.twoFactor.enabled, false); assert.equal(C.twoFactor.secret, undefined); assert.deepEqual(C.twoFactor.backupCodes, []);
    const resetLink = r.body.data.devLink; assert.match(resetLink, /^http:\/\/localhost:5173\/accept-invite\?token=[a-f0-9]{64}$/);
    const resetTok = resetLink.split('token=')[1];
    p = await call('GET', `/auth/invite/${resetTok}`); assert.equal(p.status, 200); assert.equal(p.body.data.kind, 'reset_2fa'); assert.equal(p.body.data.email, C.email);
    p = await call('POST', `/auth/invite/${resetTok}/start`, null, { password: 'wrong-password-123' }); assert.equal(p.status, 400);
    assert.equal(store.invites.find((i) => i.kind === 'reset_2fa').attempts, 1);
    p = await call('POST', `/auth/invite/${resetTok}/start`, null, { password: 'Correct-horse-battery-1' }); assert.equal(p.status, 200); assert.match(p.body.data.qrDataUrl, /^data:image\/png/);
    secret = p.body.data.secret;
    p = await call('POST', `/auth/invite/${resetTok}/complete`, null, { code: wrongCode(secret) }); assert.equal(p.status, 400);
    p = await call('POST', `/auth/invite/${resetTok}/complete`, null, { code: authenticator.generate(secret) }); assert.equal(p.status, 200); assert.equal(p.body.data.backupCodes.length, 10);
    assert.equal(C.twoFactor.enabled, true); assert.ok(C.twoFactor.secret); assert.equal(C.twoFactor.backupCodes.length, 10);
    p = await call('GET', `/auth/invite/${resetTok}`); assert.equal(p.status, 410, 'a link works once');
  });

  it('invites: create, duplicates, resend', async () => {
    // 7. invites
    r = await call('POST', '/admin/admins/invites', A, { email: 'not-an-email', name: 'Eve', role: 'analyst' }); assert.equal(r.status, 400);
    r = await call('POST', '/admin/admins/invites', A, { email: 'Alice@x.lk', name: 'Eve', role: 'analyst' }); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'ALREADY_EXISTS');
    r = await call('POST', '/admin/admins/invites', A, { email: 'eve@x.lk', name: 'Eve Silva', role: 'root' }); assert.equal(r.status, 400);
    store.failAudit = true; r = await call('POST', '/admin/admins/invites', A, { email: 'eve@x.lk', name: 'Eve Silva', role: 'analyst' }); store.failAudit = false; assert.equal(r.status, 503);
    assert.equal(store.invites.filter((i) => i.email === 'eve@x.lk').length, 0);
    r = await call('POST', '/admin/admins/invites', A, { email: 'Eve@X.lk', name: 'Eve Silva', role: 'analyst' }); assert.equal(r.status, 201);
    assert.ok(new Date(r.body.data.expiresAt) - Date.now() > 47.9 * 3600e3 && new Date(r.body.data.expiresAt) - Date.now() <= 48 * 3600e3);
    assert.ok(!JSON.stringify(r.body.data).includes('tokenHash'));
    inviteId = r.body.data.id; inviteTok = r.body.data.devLink.split('token=')[1];
    assert.ok(!JSON.stringify(store.invites).includes(inviteTok), 'the token itself is never stored');
    r = await call('POST', '/admin/admins/invites', A, { email: 'eve@x.lk', name: 'Eve Silva', role: 'analyst' }); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'INVITE_PENDING');
    r = await call('GET', '/admin/admins/invites', A); assert.equal(r.body.data.length, 1);
    r = await call('POST', `/admin/admins/invites/${inviteId}/resend`, A); assert.equal(r.status, 200);
    p = await call('GET', `/auth/invite/${inviteTok}`); assert.equal(p.status, 410, 'old link stops working after a resend');
    inviteTok = r.body.data.devLink.split('token=')[1];
  });

  it('accepting an invite creates the account (once)', async () => {
    // 8. public: accept the invite
    p = await call('GET', `/auth/invite/${'0'.repeat(64)}`); assert.equal(p.status, 410);
    p = await call('GET', `/auth/invite/short`); assert.equal(p.status, 410);
    p = await call('GET', `/auth/invite/${inviteTok}`); assert.deepEqual(p.body.data, { kind: 'invite', email: 'eve@x.lk', name: 'Eve Silva', role: 'analyst' });
    p = await call('POST', `/auth/invite/${inviteTok}/complete`, null, { code: '123456' }); assert.equal(p.status, 400); // not started
    p = await call('POST', `/auth/invite/${inviteTok}/start`, null, { password: 'short' }); assert.equal(p.status, 400);
    p = await call('POST', `/auth/invite/${inviteTok}/start`, null, { password: 'Brand-new-passphrase-9' }); assert.equal(p.status, 200); secret = p.body.data.secret;
    const before = store.admins.length;
    for (let i = 0; i < 4; i += 1) { p = await call('POST', `/auth/invite/${inviteTok}/complete`, null, { code: wrongCode(secret) }); assert.equal(p.status, 400); }
    const good = authenticator.generate(secret);
    const [x, y] = await Promise.all([call('POST', `/auth/invite/${inviteTok}/complete`, null, { code: good }), call('POST', `/auth/invite/${inviteTok}/complete`, null, { code: good })]);
    assert.deepEqual([x.status, y.status].sort(), [200, 410], 'a double click creates one account');
    assert.equal(store.admins.length, before + 1);
    const eve = store.admins.find((a) => a.email === 'eve@x.lk'); assert.equal(eve.role, 'analyst'); assert.equal(eve.twoFactor.enabled, true); assert.equal(eve.twoFactor.backupCodes.length, 10);
    assert.ok(eve.passwordHash.startsWith('$2'), 'password stored hashed'); assert.ok(!eve.passwordHash.includes('Brand-new'));
    assert.equal(store.audit.at(-1).action, 'admin.invite_accept'); assert.equal(store.audit.at(-1).adminId, String(eve._id));
  });

  it('wrong codes, expired and revoked links; the audit trail', async () => {
    // 9. five wrong codes kill the link; expired and revoked links
    r = await call('POST', '/admin/admins/invites', A, { email: 'frank@x.lk', name: 'Frank Perera', role: 'safety' }); const t2 = r.body.data.devLink.split('token=')[1]; const id2 = r.body.data.id;
    p = await call('POST', `/auth/invite/${t2}/start`, null, { password: 'Another-long-passphrase-1' }); assert.equal(p.status, 200);
    store.wrongSecret = p.body.data.secret;
    for (let i = 0; i < 5; i += 1) await call('POST', `/auth/invite/${t2}/complete`, null, { code: wrongCode(store.wrongSecret) });
    p = await call('GET', `/auth/invite/${t2}`); assert.equal(p.status, 410, 'five wrong codes cancel the link');
    r = await call('POST', '/admin/admins/invites', A, { email: 'gina@x.lk', name: 'Gina Fonseka', role: 'analyst' }); const t3 = r.body.data.devLink.split('token=')[1];
    store.invites.find((i) => i.email === 'gina@x.lk').expiresAt = new Date(Date.now() - 1000);
    p = await call('GET', `/auth/invite/${t3}`); assert.equal(p.status, 410, 'expired');
    r = await call('GET', '/admin/admins/invites', A); assert.ok(r.body.data.find((i) => i.email === 'gina@x.lk').expired);
    r = await call('POST', '/admin/admins/invites', A, { email: 'gina@x.lk', name: 'Gina Fonseka', role: 'analyst' }); assert.equal(r.status, 201, 'an expired invite can be replaced');
    const id4 = r.body.data.id; const t4 = r.body.data.devLink.split('token=')[1];
    r = await call('DELETE', `/admin/admins/invites/${id4}`, A); assert.equal(r.status, 200); p = await call('GET', `/auth/invite/${t4}`); assert.equal(p.status, 410, 'revoked');
    r = await call('DELETE', `/admin/admins/invites/${id4}`, A); assert.equal(r.status, 404);

    const actions = store.audit.map((x) => x.action);
    for (const a of ['admin.invite', 'admin.invite_resend', 'admin.invite_revoke', 'admin.invite_accept', 'role.change', 'admin.deactivate', 'admin.reactivate', 'admin.force_signout', 'admin.reset_2fa', 'account.2fa_change']) assert.ok(actions.includes(a), a);
    assert.ok(!JSON.stringify(store.audit).match(/Brand-new|Correct-horse|passwordHash|secret/i), 'no password or secret in the audit log');
  });

  it('rolls back 2FA, trusted devices, sessions, links and audit when mail fails', async () => {
    const admin = mkAdmin('Tara', 'operations', { trustedDevices: [{ hash: 'device' }] });
    const before = snapshot();
    sendMail.mockRejectedValueOnce(new Error('Simulated mail refusal'));
    const res = await call('POST', '/admin/admins/' + admin._id + '/reset-2fa', A, { reason: R });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'MAIL_UNAVAILABLE');
    assert.deepEqual(snapshot(), before);
  });

  it('leaves a previous reset link usable if a second reset fails', async () => {
    const admin = mkAdmin('Nila', 'safety');
    const path = '/admin/admins/' + admin._id + '/reset-2fa';
    const ok = await call('POST', path, A, { reason: R });
    const token = new URL(ok.body.data.devLink).searchParams.get('token');
    const before = snapshot();
    sendMail.mockRejectedValueOnce(new Error('Offline'));
    assert.equal((await call('POST', path, A, { reason: R })).status, 503);
    assert.deepEqual(snapshot(), before);
    assert.equal((await call('GET', '/auth/invite/' + token)).status, 200);
  });

  it('failed invite and failed resend do not publish a success audit or lose the old link', async () => {
    const path = '/admin/admins/invites';
    const data = { name: 'New Tester', email: 'tester@example.com', role: 'safety' };
    const before = snapshot();
    sendMail.mockResolvedValueOnce({ rejected: [data.email] });
    assert.equal((await call('POST', path, A, data)).status, 503);
    assert.deepEqual(snapshot(), before);
    const ok = await call('POST', path, A, data);
    const token = new URL(ok.body.data.devLink).searchParams.get('token');
    const after = snapshot();
    sendMail.mockRejectedValueOnce(new Error('Simulated mail refusal'));
    assert.equal((await call('POST', path + '/' + ok.body.data.id + '/resend', A)).status, 503);
    assert.deepEqual(snapshot(), after);
    assert.equal((await call('GET', '/auth/invite/' + token)).status, 200);
  });

  it('rolls back a successful audit write if the account write fails later', async () => {
    const before = snapshot();
    failAccountWrite = true;
    try {
      const res = await call('PATCH', '/admin/admins/' + C._id + '/role', A, { role: 'operations', reason: R });
      assert.equal(res.status, 503);
      assert.deepEqual(snapshot(), before);
    } finally { failAccountWrite = false; }
  });

  it('a retried transaction sends exactly one message for the same token', async () => {
    sendMail.mockClear();
    retryOnce = true;
    const response = await call('POST', '/admin/admins/invites', A, {
      name: 'Retry Tester', role: 'operations', email: 'retry@example.com',
    });
    assert.equal(response.status, 201);
    assert.equal(sendMail.mock.calls.length, 1);
    assert.ok(sendMail.mock.calls[0][0].text.includes(response.body.data.devLink));
    assert.equal(store.invites.filter(i => i.email === 'retry@example.com').length, 1);
  });

  it('strict audit failure leaves setup retryable and successful setup clears temporary secrets', async () => {
    const response = await call('POST', '/admin/admins/invites', A, {
      name: 'Finish Tester', role: 'analyst', email: 'finish@example.com',
    });
    const token = new URL(response.body.data.devLink).searchParams.get('token');
    const link = '/auth/invite/' + token;
    const setup = await call('POST', link + '/start', null, { password: 'test-only-passphrase-834' });
    const code = authenticator.generate(setup.body.data.secret);
    const before = snapshot();
    store.failAudit = true;
    try {
      assert.equal((await call('POST', link + '/complete', null, { code })).status, 503);
    } finally { store.failAudit = false; }
    assert.deepEqual(snapshot(), before);
    const done = await call('POST', link + '/complete', null, { code });
    assert.equal(done.status, 200);
    assert.equal(done.body.data.backupCodes.length, 10);
    const invite = store.invites.find(row => row.email === 'finish@example.com');
    assert.ok(invite.usedAt);
    assert.equal(invite.passwordHash, undefined);
    assert.equal(invite.pendingSecret, undefined);
  });

  it('uses a shared policy lock and keeps two active supers when two changes compete', async () => {
    const third = mkAdmin('Third', 'super_admin');
    const start = flags.lockWrites;
    const results = await Promise.all([B, third].map(a =>
      call('POST', '/admin/admins/' + a._id + '/deactivate', A, { reason: R })));
    assert.deepEqual(results.map(x => x.status).sort(), [200, 409]);
    assert.equal(flags.lockWrites - start, 2);
    assert.equal(store.admins.filter(a => a.status === 'active' && a.role === 'super_admin').length, 2);
  });

  it('prevents actual account writes from a development bypass session', async () => {
    vi.stubEnv('DEV_BYPASS_AUTH', 'true');
    try {
      const res = await call('POST', '/admin/admins/invites', null, {
        name: 'Temporary Tester', email: 'bypass@example.com', role: 'safety',
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'SESSION_REQUIRED');
    } finally { vi.stubEnv('DEV_BYPASS_AUTH', 'false'); }
  });
});
