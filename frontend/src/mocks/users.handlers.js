/*
  MOCK API FOR THE USERS PAGES (P04 now, P05 later) - Member 2

  Only used when frontend/.env has VITE_USE_MOCKS=true. MSW (Mock Service Worker) then answers
  the browser's requests with this fake data instead of calling the real backend.
  Useful for building pages without the backend running.

  It copies the REAL backend's behaviour (backend/src/modules/users/users.routes.js):
    - the same answer shape: { data: [...], meta: { page, limit, total, updatedAt, counts } }
    - email and mobile already masked, exactly like the backend does it
    - tabs all / passengers / drivers / suspended / new, combined with the filters (AND)
    - search: part of a NAME, or a FULL email / mobile only (privacy rule)
    - sorting on name, joinedAt, status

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
    version: 0,
  };
});

// What the browser receives: everything except the full email and mobile
const toListItem = ({ fullEmail, fullMobile, ...safe }) => safe; // eslint-disable-line no-unused-vars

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
      (!p.get('joinedFrom') || u.joinedAt.slice(0, 10) >= p.get('joinedFrom')) &&
      (!p.get('joinedTo') || u.joinedAt.slice(0, 10) <= p.get('joinedTo')));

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
];