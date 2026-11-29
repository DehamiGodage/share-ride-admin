//later member 2 replaces

import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const NAMES = [
  'Nimal Perera', 'Kasun Silva', 'Amali Fernando', 'Dilani Jayasinghe', 'Ruwan Bandara',
  'Sachini Wickramasinghe', 'Tharindu Gunawardena', 'Nadeesha Rathnayake', 'Chamara Dissanayake', 'Isuri Herath',
];

const USERS = Array.from({ length: 57 }, (_, i) => {
  const name = NAMES[i % NAMES.length];
  return {
    id: `USR-${1001 + i}`,
    name,
    email: `${name[0].toLowerCase()}***@gmail.com`,
    roles: i % 3 === 0 ? ['driver'] : ['passenger'],
    status: i % 7 === 0 ? 'suspended' : 'active',
    rating: Number((3 + (i % 5) * 0.5).toFixed(1)),
    joinedAt: new Date(Date.UTC(2026, 10, 12) - i * 1.3 * 86400000).toISOString(),
  };
});

export const usersHandlers = [
  http.get(`${API}/admin/users`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const q = (p.get('q') || '').toLowerCase();
    const tab = p.get('tab') || 'all';
    const page = Number(p.get('page') || 1);
    const limit = Number(p.get('limit') || 25);
    const [sortKey, sortDir] = (p.get('sort') || 'joinedAt:desc').split(':');

    const inTab = (u, t) =>
      t === 'all' ? true
        : t === 'passengers' ? u.roles.includes('passenger')
          : t === 'drivers' ? u.roles.includes('driver')
            : t === 'suspended' ? u.status === 'suspended' : true;

    let rows = USERS.filter((u) => inTab(u, tab));
    if (q) rows = rows.filter((u) => `${u.id} ${u.name}`.toLowerCase().includes(q));
    if (p.get('role')) rows = rows.filter((u) => u.roles.includes(p.get('role')));
    if (p.get('status')) rows = rows.filter((u) => u.status === p.get('status'));
    if (p.get('joinedFrom')) rows = rows.filter((u) => u.joinedAt.slice(0, 10) >= p.get('joinedFrom'));
    if (p.get('joinedTo')) rows = rows.filter((u) => u.joinedAt.slice(0, 10) <= p.get('joinedTo'));
    if (p.get('ratingMin')) rows = rows.filter((u) => u.rating >= Number(p.get('ratingMin')));
    if (p.get('ratingMax')) rows = rows.filter((u) => u.rating <= Number(p.get('ratingMax')));

    rows = [...rows].sort((a, b) => {
      const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]), undefined, { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return HttpResponse.json({
      data: rows.slice((page - 1) * limit, page * limit),
      meta: {
        page, limit, total: rows.length, updatedAt: new Date().toISOString(),
        counts: Object.fromEntries(['all', 'passengers', 'drivers', 'suspended'].map((t) => [t, USERS.filter((u) => inTab(u, t)).length])),
      },
    });
  }),
];