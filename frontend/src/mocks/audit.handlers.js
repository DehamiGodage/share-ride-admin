// Mock API for P22 Audit log. Only used when VITE_USE_MOCKS=true.
// Acts as a Super Admin (sees everyone, can export). The real backend enforces the roles.
import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const ok = (data, meta) => HttpResponse.json(meta ? { data, meta } : { data });
const fail = (status, code, message) => HttpResponse.json({ error: { code, message } }, { status });

const ADMINS = [
  { id: 'USR-0001', name: 'Dehami Godage', role: 'super_admin' },
  { id: 'USR-0002', name: 'Nimal Fernando', role: 'operations' },
  { id: 'USR-0003', name: 'Kasuni Silva', role: 'safety' },
];
const ACTIONS = [
  ['auth.login', null, null, 'success'], ['auth.logout', null, null, 'success'],
  ['user.suspend', 'user', 'USR-1042', 'success', 'Repeated no-shows', { status: 'active', suspendedUntil: null }, { status: 'suspended', suspendedUntil: '2026-12-31T18:29:59.999Z' }],
  ['user.reactivate', 'user', 'USR-1042', 'success', 'Appeal accepted', { status: 'suspended' }, { status: 'active' }],
  ['user.reveal_contact', 'user', 'USR-2201', 'success', 'Verifying driver identity by phone', null, { revealed: ['mobile'] }],
  ['driver.approve', 'driver_application', 'DRV-310', 'success', 'Documents verified', { status: 'pending' }, { status: 'approved' }],
  ['driver.reject', 'driver_application', 'DRV-311', 'success', 'Licence expired', { status: 'pending' }, { status: 'rejected', note: 'Licence expired' }],
  ['config.update', 'setting', 'maintenance', 'success', 'Planned maintenance', { enabled: false }, { enabled: true, message: 'Back at 02:00' }],
  ['ride.cancel', 'ride', 'RD-5541', 'success', 'Driver reported vehicle breakdown', { status: 'open' }, { status: 'cancelled' }],
  ['document.view', 'driver_application', 'DRV-310', 'success', 'Checking licence photo'],
  ['report.resolve', 'report', 'RPT-88', 'success', 'Warning sent to the driver'],
  ['account.password_change', 'admin', 'USR-0002', 'success'],
  ['auth.login_failed', null, null, 'failure'],
  ['user.suspend', 'user', 'USR-3090', 'failure', 'Version changed by another admin'],
];

const entries = [];
for (let i = 0; i < 137; i += 1) {
  const [action, targetType, targetId, result, reason, before, after] = ACTIONS[(i * 5) % ACTIONS.length];
  const admin = ADMINS[(i * 7) % ADMINS.length];
  entries.push({
    id: `66a0${String(i).padStart(20, '0')}`,
    time: new Date(Date.now() - i * 5.3 * 3600e3 - (i % 7) * 60e3).toISOString(),
    adminId: action === 'auth.login_failed' ? 'someone@example.com' : admin.id,
    adminName: action === 'auth.login_failed' ? undefined : admin.name,
    role: action === 'auth.login_failed' ? undefined : admin.role,
    action, targetType: targetType || undefined, targetId: targetId || undefined, result,
    ip: `203.94.${10 + (i % 5)}.${20 + (i % 40)}`,
    reason: reason ?? null, before: before ?? null, after: after ?? null,
  });
}

function matches(e, q) {
  if (q.get('adminId') && e.adminId !== q.get('adminId')) return false;
  const a = q.get('action');
  if (a && !(a.endsWith('.*') ? e.action.startsWith(a.slice(0, -1)) : e.action === a)) return false;
  if (q.get('targetType') && e.targetType !== q.get('targetType')) return false;
  if (q.get('targetId') && e.targetId !== q.get('targetId')) return false;
  if (q.get('result') && e.result !== q.get('result')) return false;
  const t = new Date(e.time).getTime();
  if (q.get('from') && t < new Date(q.get('from')).getTime()) return false;
  if (q.get('to') && t > new Date(q.get('to')).getTime()) return false;
  return true;
}

export const auditHandlers = [
  http.get(`${API}/admin/audit/filters`, () =>
    ok({
      actions: [...new Set(ACTIONS.map((a) => a[0]).concat(['audit.export', 'booking.force_cancel', 'role.change', 'admin.invite']))].sort(),
      targetTypes: ['admin', 'driver_application', 'ride', 'report', 'setting', 'user'],
      admins: ADMINS,
    })),

  http.get(`${API}/admin/audit/:id`, ({ params }) => {
    const e = entries.find((x) => x.id === params.id);
    return e ? ok(e) : fail(404, 'NOT_FOUND', 'Audit entry not found');
  }),

  http.get(`${API}/admin/audit`, ({ request }) => {
    const q = new URL(request.url).searchParams;
    const page = Math.max(1, parseInt(q.get('page'), 10) || 1);
    const limit = [25, 50, 100].includes(parseInt(q.get('limit'), 10)) ? parseInt(q.get('limit'), 10) : 25;
    const list = entries.filter((e) => matches(e, q));
    return ok(list.slice((page - 1) * limit, page * limit), { page, limit, total: list.length, updatedAt: new Date().toISOString() });
  }),

  http.post(`${API}/admin/audit/export`, async ({ request }) => {
    const body = await request.json().catch(() => ({}));
    const q = new URLSearchParams(Object.entries(body).filter(([, v]) => typeof v === 'string'));
    const list = entries.filter((e) => matches(e, q));
    const cell = (v) => {
      let s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['Time (UTC)', 'Admin ID', 'Admin name', 'Role', 'Action', 'Target type', 'Target ID', 'Result', 'IP address', 'Reason', 'Before', 'After'];
    const lines = [head.join(',')].concat(list.map((e) => [e.time, e.adminId, e.adminName, e.role, e.action, e.targetType, e.targetId, e.result, e.ip, e.reason, e.before, e.after].map(cell).join(',')));
    // The export is itself logged, so it appears at the top of the list
    entries.unshift({ id: `66a0exp${Date.now()}`, time: new Date().toISOString(), adminId: 'USR-0001', adminName: 'Dehami Godage', role: 'super_admin', action: 'audit.export', targetType: 'audit_log', result: 'success', ip: '127.0.0.1', reason: null, before: null, after: { rowCount: list.length, truncated: false, filters: Object.fromEntries(q) } });
    return ok({ filename: 'audit-log-mock.csv', rowCount: list.length, truncated: false, csv: `﻿${lines.join('\r\n')}\r\n` });
  }),
];
