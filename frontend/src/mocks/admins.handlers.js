// Mock API for P24 Admin accounts and the accept-invite page. Only used when VITE_USE_MOCKS=true.
// It follows the same rules as the backend (no self changes, at least two active Super Admins, reasons required)
// so every message on the page can be seen without a database.
import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const ok = (data, meta, status = 200) => HttpResponse.json(meta ? { data, meta } : { data }, { status });
const fail = (status, code, message) => HttpResponse.json({ error: { code, message } }, { status });

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const inHours = (h) => new Date(Date.now() + h * 3600e3).toISOString();
const ME = 'USR-0001'; // the mock sign-in is "Dev Admin" with this id

const admins = [
  { id: ME, name: 'Dev Admin', email: 'dev@shareride.lk', role: 'super_admin', status: 'active', twoFactorEnabled: true, lastLoginAt: ago(0.2), createdAt: ago(900) },
  { id: 'USR-0002', name: 'Dehami Godage', email: 'dehami@shareride.lk', role: 'super_admin', status: 'active', twoFactorEnabled: true, lastLoginAt: ago(5), createdAt: ago(800) },
  { id: 'USR-0003', name: 'Nimal Fernando', email: 'nimal@shareride.lk', role: 'operations', status: 'active', twoFactorEnabled: true, lastLoginAt: ago(27), createdAt: ago(500) },
  { id: 'USR-0004', name: 'Kasuni Silva', email: 'kasuni@shareride.lk', role: 'safety', status: 'active', twoFactorEnabled: false, lastLoginAt: null, createdAt: ago(300) },
  { id: 'USR-0005', name: 'Ruwan Perera', email: 'ruwan@shareride.lk', role: 'analyst', status: 'deactivated', twoFactorEnabled: true, lastLoginAt: ago(2000), createdAt: ago(1200) },
];
let invites = [
  { id: 'INV-1', email: 'amaya@shareride.lk', name: 'Amaya Jayawardena', role: 'operations', invitedBy: 'Dev Admin', expiresAt: inHours(30), expired: false },
  { id: 'INV-2', email: 'tharindu@shareride.lk', name: 'Tharindu Weerasinghe', role: 'analyst', invitedBy: 'Dehami Godage', expiresAt: ago(6), expired: true },
];

const D = (full) => (full ? { full: true, actions: ['view', 'suspend', 'send', 'full'], scope: null } : null);
const G = (actions, scope = null) => ({ full: false, actions, scope });
const V = G(['view']);
const MATRIX = {
  dashboard: { super_admin: D(1), operations: D(1), safety: D(1), analyst: G(['view'], 'aggregates') },
  users: { super_admin: D(1), operations: D(1), safety: G(['view', 'suspend']), analyst: null },
  driver_applications: { super_admin: D(1), operations: D(1), safety: V, analyst: null },
  drivers_vehicles: { super_admin: D(1), operations: D(1), safety: V, analyst: null },
  rides_bookings: { super_admin: D(1), operations: D(1), safety: V, analyst: G(['view'], 'anonymised') },
  live_map: { super_admin: D(1), operations: G(['view'], 'counts'), safety: D(1), analyst: G(['view'], 'counts') },
  sos_reports: { super_admin: D(1), operations: V, safety: D(1), analyst: null },
  ratings: { super_admin: D(1), operations: V, safety: D(1), analyst: V },
  notifications: { super_admin: D(1), operations: G(['view', 'send']), safety: G(['view', 'send']), analyst: null },
  pricing_rules: { super_admin: D(1), operations: V, safety: null, analyst: V },
  content_locations: { super_admin: D(1), operations: V, safety: V, analyst: null },
  analytics: { super_admin: D(1), operations: D(1), safety: D(1), analyst: D(1) },
  audit_log: { super_admin: D(1), operations: G(['view'], 'own'), safety: G(['view'], 'own'), analyst: null },
  system_health: { super_admin: D(1), operations: V, safety: null, analyst: V },
  admin_accounts: { super_admin: D(1), operations: null, safety: null, analyst: null },
};
const ROLES = ['super_admin', 'operations', 'safety', 'analyst'];

const activeSupers = () => admins.filter((a) => a.role === 'super_admin' && a.status === 'active').length;
const meta = () => ({ total: admins.length, activeSuperAdmins: activeSupers(), minSuperAdmins: 2 });
const reasonOk = (b) => typeof b?.reason === 'string' && b.reason.trim().length >= 5;
const MIN = () => fail(409, 'MIN_SUPER_ADMINS', 'At least 2 active Super Admins must exist. Invite another Super Admin first.');
const SELF = (role) => fail(403, 'SELF_CHANGE_NOT_ALLOWED', role ? 'Nobody can change their own role.' : 'You cannot do this to your own account here. Use My account instead.');

export const adminsHandlers = [
  http.get(`${API}/admin/admins/roles`, () => ok(ROLES.map((role) => ({ role, permissions: Object.fromEntries(Object.entries(MATRIX).map(([a, r]) => [a, r[role]])) })))),
  http.get(`${API}/admin/admins/invites`, () => ok(invites)),
  http.get(`${API}/admin/admins`, () => ok(admins, meta())),

  http.post(`${API}/admin/admins/invites`, async ({ request }) => {
    const b = await request.json();
    const email = String(b.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S{2,}$/.test(email)) return fail(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
    if (!ROLES.includes(b.role)) return fail(400, 'VALIDATION_ERROR', 'Pick a role.');
    if (admins.some((a) => a.email === email)) return fail(409, 'ALREADY_EXISTS', 'An admin with this email already exists.');
    if (invites.some((i) => i.email === email && !i.expired)) return fail(409, 'INVITE_PENDING', 'This email already has an invite that has not expired. Resend or revoke it.');
    invites = invites.filter((i) => i.email !== email);
    const inv = { id: `INV-${Date.now()}`, email, name: b.name, role: b.role, invitedBy: 'Dev Admin', expiresAt: inHours(48), expired: false };
    invites.unshift(inv);
    return ok({ ...inv, devLink: `${location.origin}/accept-invite?token=valid-invite` }, undefined, 201);
  }),
  http.post(`${API}/admin/admins/invites/:id/resend`, ({ params }) => {
    const inv = invites.find((i) => i.id === params.id);
    if (!inv) return fail(404, 'NOT_FOUND', 'Invite not found');
    Object.assign(inv, { expiresAt: inHours(48), expired: false });
    return ok({ ...inv, devLink: `${location.origin}/accept-invite?token=valid-invite` });
  }),
  http.delete(`${API}/admin/admins/invites/:id`, ({ params }) => {
    if (!invites.some((i) => i.id === params.id)) return fail(404, 'NOT_FOUND', 'Invite not found');
    invites = invites.filter((i) => i.id !== params.id);
    return ok({ ok: true });
  }),

  http.patch(`${API}/admin/admins/:id/role`, async ({ params, request }) => {
    const a = admins.find((x) => x.id === params.id); const b = await request.json();
    if (!a) return fail(404, 'NOT_FOUND', 'Admin not found');
    if (a.id === ME) return SELF(true);
    if (!ROLES.includes(b.role)) return fail(400, 'VALIDATION_ERROR', 'Pick a role.');
    if (!reasonOk(b)) return fail(400, 'VALIDATION_ERROR', 'A reason must be 5 to 300 characters');
    if (b.role === a.role) return fail(400, 'VALIDATION_ERROR', "That is already this admin's role.");
    if (a.role === 'super_admin' && a.status === 'active' && activeSupers() - 1 < 2) return MIN();
    a.role = b.role;
    return ok(a);
  }),
  http.post(`${API}/admin/admins/:id/deactivate`, async ({ params, request }) => {
    const a = admins.find((x) => x.id === params.id); const b = await request.json();
    if (!a) return fail(404, 'NOT_FOUND', 'Admin not found');
    if (a.id === ME) return SELF();
    if (!reasonOk(b)) return fail(400, 'VALIDATION_ERROR', 'A reason must be 5 to 300 characters');
    if (a.status !== 'active') return fail(409, 'CONFLICT', 'This admin is already deactivated.');
    if (a.role === 'super_admin' && activeSupers() - 1 < 2) return MIN();
    a.status = 'deactivated';
    return ok(a);
  }),
  http.post(`${API}/admin/admins/:id/reactivate`, async ({ params, request }) => {
    const a = admins.find((x) => x.id === params.id); const b = await request.json();
    if (!a) return fail(404, 'NOT_FOUND', 'Admin not found');
    if (!reasonOk(b)) return fail(400, 'VALIDATION_ERROR', 'A reason must be 5 to 300 characters');
    if (a.status === 'active') return fail(409, 'CONFLICT', 'This admin is already active.');
    a.status = 'active';
    return ok(a);
  }),
  http.post(`${API}/admin/admins/:id/force-signout`, async ({ params, request }) => {
    const a = admins.find((x) => x.id === params.id); const b = await request.json();
    if (!a) return fail(404, 'NOT_FOUND', 'Admin not found');
    if (a.id === ME) return SELF();
    if (!reasonOk(b)) return fail(400, 'VALIDATION_ERROR', 'A reason must be 5 to 300 characters');
    return ok({ ok: true, signedOut: 1 });
  }),
  http.post(`${API}/admin/admins/:id/reset-2fa`, async ({ params, request }) => {
    const a = admins.find((x) => x.id === params.id); const b = await request.json();
    if (!a) return fail(404, 'NOT_FOUND', 'Admin not found');
    if (a.id === ME) return SELF();
    if (!reasonOk(b)) return fail(400, 'VALIDATION_ERROR', 'A reason must be 5 to 300 characters');
    if (a.status !== 'active') return fail(409, 'CONFLICT', 'Reactivate this admin first.');
    a.twoFactorEnabled = false;
    return ok({ ok: true, expiresAt: inHours(48), devLink: `${location.origin}/accept-invite?token=valid-reset` });
  }),

  // ---- emailed links (public). Tokens: "valid-invite" and "valid-reset" work; anything else is a dead link. ----
  http.get(`${API}/auth/invite/:token`, ({ params }) => {
    if (params.token === 'valid-invite') return ok({ kind: 'invite', email: 'amaya@shareride.lk', name: 'Amaya Jayawardena', role: 'operations' });
    if (params.token === 'valid-reset') return ok({ kind: 'reset_2fa', email: 'kasuni@shareride.lk', name: 'Kasuni Silva', role: null });
    return fail(410, 'INVITE_INVALID', 'This link is not valid any more. Ask a Super Admin for a new one.');
  }),
  http.post(`${API}/auth/invite/:token/start`, async ({ params, request }) => {
    const b = await request.json();
    if (params.token === 'valid-reset' && b.password !== 'correct-password-1') return fail(400, 'VALIDATION_ERROR', 'Your password is not correct.');
    if (params.token === 'valid-invite' && String(b.password || '').length < 12) return fail(400, 'VALIDATION_ERROR', 'Password must be at least 12 characters.');
    const qr = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="#fff"/><rect x="12" y="12" width="48" height="48" fill="#24213b"/><rect x="120" y="12" width="48" height="48" fill="#24213b"/><rect x="12" y="120" width="48" height="48" fill="#24213b"/><rect x="84" y="84" width="24" height="24" fill="#24213b"/></svg>')}`;
    return ok({ secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/mock', qrDataUrl: qr });
  }),
  http.post(`${API}/auth/invite/:token/complete`, async ({ request }) => {
    const b = await request.json();
    if (b.code !== '123456') return fail(400, 'VALIDATION_ERROR', 'That code is not correct. Check your app and try again.');
    return ok({ backupCodes: ['k3f9-2mqa', 'x7b1-p0zd', 'h8c2-w5ne', 'q4t6-y1ju', 'm9a3-s7gv', 'r2d8-l6bo', 'n5e0-c4xi', 'z1u7-f3ka', 'v6w4-j9hp', 'b0y5-t2mr'] });
  }),
];