/*
  MOCK API FOR THE USERS PAGES (P04 Users list, P05 User detail) - Member 2

  Only used when frontend/.env has VITE_USE_MOCKS=true. MSW (Mock Service Worker) then answers
  the browser's requests with this fake data instead of calling the real backend.
  Useful for building pages without the backend running.

  It copies the REAL backend's behaviour (backend/src/modules/users/users.routes.js):
    - the same answer shape: { data: [...], meta: { page, limit, total, updatedAt, counts } }
    - email and mobile already masked, exactly like the backend does it
    - tabs all / passengers / drivers / suspended / new, combined with the filters (AND)
    - search: part of a NAME, or a FULL email / mobile only (privacy rule)
    - sorting on name, joinedAt, status
    - P05: detail (date of birth masked too), reveal (one field, reason of 5+ characters,
      404 for unknown users), notes (newest first, 1-1000 characters)
    - suspend / reactivate: reason of 5+ characters, version check (409 CONFLICT on a mismatch
      or when already in that state), version goes up by 1 on each change
    - activity: suspends, reactivates and reveals done while the mock runs (newest first), then
      "Account created". Like the backend, no IP address or browser is included.

  All data is invented. Never put real user data in mocks.
*/

import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const DAY = 24 * 60 * 60 * 1000;
const NAMES = [
  'Nimal Perera', 'Kavindi Silva', 'Kasun Fernando', 'Nethmi Jayasinghe', 'Ruwan Bandara',
  'Sanduni Wickramasinghe', 'Tharindu Rathnayake', 'Dilini Herath', 'Chamara Gunawardena', 'Hiruni Dissanayake',
];

// The same masking as backend/src/core/mask.js
const maskEmail = (e) => e.replace(/^(.).*(@.*)$/, '$1***$2');
const maskMobile = (m) => `${m.slice(0, 3)} ${m.slice(3, 5)} *** ${m.slice(-4)}`;

// 40 fake users. The full email and mobile are kept only so the search can match them in full.
const USERS = Array.from({ length: 40 }, (_, i) => {
  const name = NAMES[i % NAMES.length];
  const email = `${name.toLowerCase().replace(' ', '.')}.${i + 1}@example.com`;
  const mobile = `+9479${String(1000000 + i * 7919).slice(-7)}`;
  const suspended = i % 11 === 5;
  return {
    id: (i + 1).toString(16).padStart(24, '0'), // looks like a MongoDB id
    name,
    photoUrl: null,
    fullEmail: email,
    fullMobile: mobile,
    email: maskEmail(email),
    mobile: maskMobile(mobile),
    roles: [i % 3 === 0 ? 'driver' : 'passenger'],
    status: suspended ? 'suspended' : 'active',
    suspendedUntil: suspended && i % 2 === 1 ? new Date(Date.now() + 14 * DAY).toISOString() : null,
    emailVerified: i % 5 !== 0,
    authProvider: i % 4 === 0 ? 'google' : 'local',
    gender: i % 9 === 0 ? 'prefer_not_to_say' : i % 2 === 0 ? 'male' : 'female',
    joinedAt: new Date(Date.now() - ((i * 37) % 120) * DAY).toISOString(),
    fullDateOfBirth: `${1975 + (i % 30)}-${String((i % 12) + 1).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    suspensionReason: suspended ? 'Repeated no-shows' : null,
    version: 0,
  };
});

// Notes and activity added while the mock is running (lost on page reload, like any mock data)
const NOTES = {};
const ACTIVITY = {};
const DEV_ADMIN = { id: 'USR-0001', name: 'Dev Admin', role: 'super_admin' };

// Records an admin action, like the backend's audit log entry for this user
function addActivity(userId, action, label, reason, until = null) {
  const event = { id: `ACT-${Date.now()}-${Math.random()}`, at: new Date().toISOString(), source: 'admin',
    action, label, result: 'success', by: DEV_ADMIN, reason, until };
  ACTIVITY[userId] = [event, ...(ACTIVITY[userId] || [])];
}

// What the browser receives: everything except the full (secret) values
// eslint-disable-next-line no-unused-vars
const toListItem = ({ fullEmail, fullMobile, fullDateOfBirth, suspensionReason, ...safe }) => safe;

// P05 detail: the list fields plus date of birth (masked) and the suspension reason
const toDetail = (u) => ({
  ...toListItem(u),
  dateOfBirth: '**/**/****',
  suspensionReason: u.suspensionReason,
  updatedAt: u.joinedAt,
});

// The same error format as the real backend: { error: { code, message } }
const fail = (status, code, message) => HttpResponse.json({ error: { code, message } }, { status });
const findUser = (id) => USERS.find((u) => u.id === id);

// Shared checks for suspend and reactivate: user exists, reason, version. Returns an error answer or null.
function checkStatusChange(u, body) {
  if (!u) return fail(404, 'NOT_FOUND', 'User not found');
  if (typeof body.reason !== 'string' || body.reason.trim().length < 5) {
    return fail(400, 'VALIDATION_ERROR', 'A reason of at least 5 characters is required');
  }
  if (!Number.isInteger(body.version)) {
    return fail(400, 'VALIDATION_ERROR', 'version is required: send the version number you loaded');
  }
  if (body.version !== u.version) {
    return HttpResponse.json({ error: {
      code: 'CONFLICT',
      message: 'This user was changed by someone else. Reload the page and try again.',
      details: { currentVersion: u.version },
    } }, { status: 409 });
  }
  return null;
}

// The day (YYYY-MM-DD) in Sri Lanka time, like the backend's "joined from/to" filter
const colomboDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });

// Same tab rules as the backend
const inTab = (u, tab) => {
  switch (tab) {
    case 'passengers': return u.roles.includes('passenger');
    case 'drivers': return u.roles.includes('driver');
    case 'suspended': return u.status === 'suspended';
    case 'new': return Date.now() - Date.parse(u.joinedAt) <= 7 * DAY;
    default: return true;
  }
};

// Same search rules as the backend: name partly, email and mobile only in full
function matchesSearch(u, raw) {
  const q = raw.trim().toLowerCase();
  if (!q) return true;
  if (q.includes('@')) return u.fullEmail === q;
  let digits = q.replace(/[\s\-()+]/g, '');
  if (/^\d+$/.test(digits)) {
    if (digits.length === 10 && digits.startsWith('0')) digits = '94' + digits.slice(1);
    else if (digits.length === 9) digits = '94' + digits;
    if (/^94\d{9}$/.test(digits)) return u.fullMobile === '+' + digits;
  }
  return u.name.toLowerCase().includes(q);
}

export const usersHandlers = [
  // GET /admin/users (P04)
  http.get(`${API}/admin/users`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const tab = p.get('tab') || 'all';
    const page = Number(p.get('page') || 1);
    const limit = Number(p.get('limit') || 25);
    const [sortKey, sortDir] = (p.get('sort') || 'joinedAt:desc').split(':');

    // Search and filters (without the tab), used for both the rows and the tab counts
    const base = USERS.filter((u) =>
      matchesSearch(u, p.get('q') || '') &&
      (!p.get('role') || u.roles.includes(p.get('role'))) &&
      (!p.get('status') || u.status === p.get('status')) &&
      (!p.get('gender') || u.gender === p.get('gender')) &&
      (!p.get('joinedFrom') || colomboDay(u.joinedAt) >= p.get('joinedFrom')) &&
      (!p.get('joinedTo') || colomboDay(u.joinedAt) <= p.get('joinedTo')));

    const rows = base
      .filter((u) => inTab(u, tab))
      .sort((a, b) => {
        const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]), undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });

    return HttpResponse.json({
      data: rows.slice((page - 1) * limit, page * limit).map(toListItem),
      meta: {
        page,
        limit,
        total: rows.length,
        updatedAt: new Date().toISOString(),
        counts: Object.fromEntries(['all', 'passengers', 'drivers', 'suspended', 'new']
          .map((t) => [t, base.filter((u) => inTab(u, t)).length])),
      },
    });
  }),

  // GET /admin/users/:id (P05)
  http.get(`${API}/admin/users/:id`, ({ params }) => {
    const u = findUser(params.id);
    return u ? HttpResponse.json({ data: toDetail(u) }) : fail(404, 'NOT_FOUND', 'User not found');
  }),

  // POST /admin/users/:id/reveal (P05). The real backend also writes an audit log entry.
  http.post(`${API}/admin/users/:id/reveal`, async ({ params, request }) => {
    const u = findUser(params.id);
    if (!u) return fail(404, 'NOT_FOUND', 'User not found');
    const { fields, reason } = await request.json();
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      return fail(400, 'VALIDATION_ERROR', 'A written reason is required to reveal private data.');
    }
    const full = { email: u.fullEmail, mobile: u.fullMobile, dateOfBirth: u.fullDateOfBirth };
    if (!Array.isArray(fields) || !fields.length || !fields.every((f) => f in full)) {
      return fail(400, 'VALIDATION_ERROR', 'fields must be a non-empty list from: email, mobile, dateOfBirth');
    }
    const names = { email: 'email', mobile: 'mobile number', dateOfBirth: 'date of birth' };
    addActivity(u.id, 'user.reveal_contact', `Contact details viewed (${fields.map((f) => names[f]).join(', ')})`, reason.trim());
    return HttpResponse.json({ data: Object.fromEntries(fields.map((f) => [f, full[f]])) });
  }),

  // POST /admin/users/:id/suspend
  http.post(`${API}/admin/users/:id/suspend`, async ({ params, request }) => {
    const u = findUser(params.id);
    const body = await request.json();
    const problem = checkStatusChange(u, body);
    if (problem) return problem;
    if (u.status === 'suspended') return fail(409, 'CONFLICT', 'This user is already suspended. Reactivate them first to change the suspension.');
    Object.assign(u, { status: 'suspended', suspendedUntil: body.until || null, suspensionReason: body.reason.trim() });
    u.version += 1;
    addActivity(u.id, 'user.suspend', body.until ? 'Suspended until a set date' : 'Suspended permanently', body.reason.trim(), body.until || null);
    return HttpResponse.json({ data: toDetail(u) });
  }),

  // POST /admin/users/:id/reactivate
  http.post(`${API}/admin/users/:id/reactivate`, async ({ params, request }) => {
    const u = findUser(params.id);
    const body = await request.json();
    const problem = checkStatusChange(u, body);
    if (problem) return problem;
    if (u.status !== 'suspended') return fail(409, 'CONFLICT', 'This user is not suspended.');
    Object.assign(u, { status: 'active', suspendedUntil: null, suspensionReason: null });
    u.version += 1;
    addActivity(u.id, 'user.reactivate', 'Reactivated', body.reason.trim());
    return HttpResponse.json({ data: toDetail(u) });
  }),

  // GET /admin/users/:id/activity (P05): admin actions newest first, then "Account created"
  http.get(`${API}/admin/users/:id/activity`, ({ params, request }) => {
    const u = findUser(params.id);
    if (!u) return fail(404, 'NOT_FOUND', 'User not found');
    const p = new URL(request.url).searchParams;
    const page = Number(p.get('page') || 1);
    const limit = Number(p.get('limit') || 25);
    const all = [...(ACTIVITY[u.id] || []), { id: `created-${u.id}`, at: u.joinedAt, source: 'account',
      action: 'account.created', label: 'Account created in the mobile app', result: 'success', by: null, reason: null, until: null }];
    return HttpResponse.json({ data: all.slice((page - 1) * limit, page * limit), meta: { page, limit, total: all.length } });
  }),

  // GET /admin/users/:id/notes (P05)
  http.get(`${API}/admin/users/:id/notes`, ({ params }) => {
    if (!findUser(params.id)) return fail(404, 'NOT_FOUND', 'User not found');
    return HttpResponse.json({ data: NOTES[params.id] || [], meta: { limit: 50 } });
  }),

  // POST /admin/users/:id/notes (P05)
  http.post(`${API}/admin/users/:id/notes`, async ({ params, request }) => {
    if (!findUser(params.id)) return fail(404, 'NOT_FOUND', 'User not found');
    const text = String((await request.json()).text || '').trim();
    if (!text) return fail(400, 'VALIDATION_ERROR', 'Note text is required');
    if (text.length > 1000) return fail(400, 'VALIDATION_ERROR', 'A note can be at most 1000 characters');
    const note = {
      id: `NOTE-${Date.now()}`,
      text,
      author: { id: 'USR-0001', name: 'Dev Admin', role: 'super_admin' },
      createdAt: new Date().toISOString(),
    };
    NOTES[params.id] = [note, ...(NOTES[params.id] || [])];
    return HttpResponse.json({ data: note }, { status: 201 });
  }),
];