// Mock API for P23 System health. Only used when VITE_USE_MOCKS=true.
import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const ok = (data) => HttpResponse.json({ data });
const fail = (status, code, message) => HttpResponse.json({ error: { code, message } }, { status });

const off = (name) => ({ name, status: 'not_configured', message: null });
const svc = (name, status, extra = {}) => ({
  name, status, latencyMs: 40, version: '1.4.2', uptimeSeconds: 3 * 86400 + 7200, p95Ms: 180, errorRate: 0.002, instances: 2, message: null, ...extra,
});

const state = {
  maintenance: { enabled: false, message: '', returnAt: null, updatedAt: null, updatedBy: null },
  alerts: [
    { id: 'a1', service: 'Bookings', severity: 'critical', message: 'Bookings is down.', firstSeenAt: new Date(Date.now() - 25 * 60e3).toISOString(), lastSeenAt: new Date().toISOString(), acknowledgedAt: null, acknowledgedBy: null },
    { id: 'a2', service: 'Notifications', severity: 'warning', message: 'Notifications is slow or returning errors.', firstSeenAt: new Date(Date.now() - 2 * 3600e3).toISOString(), lastSeenAt: new Date().toISOString(), acknowledgedAt: null, acknowledgedBy: null },
  ],
};

function snapshot() {
  const hasDown = state.alerts.some((a) => a.severity === 'critical');
  return {
    generatedAt: new Date().toISOString(),
    summary: { status: hasDown ? 'down' : 'degraded' },
    services: [
      svc('Identity Service', 'ok', { latencyMs: 35 }),
      svc('Rides', 'ok', { latencyMs: 52, p95Ms: 240 }),
      { name: 'Bookings', status: 'down', latencyMs: null, version: null, uptimeSeconds: null, p95Ms: null, errorRate: null, instances: null, message: 'The service cannot be reached.' },
      svc('Notifications', 'degraded', { latencyMs: 1800, p95Ms: 2400, errorRate: 0.04, message: 'The service answers slowly.' }),
      off('Tracking'),
      svc('Admin API', 'ok', { latencyMs: null, instances: 1, p95Ms: 95, errorRate: 0 }),
    ].map((s) => (s.status === 'not_configured' ? { ...s, latencyMs: null, version: null, uptimeSeconds: null, p95Ms: null, errorRate: null, instances: null } : s)),
    dependencies: [{ name: 'MongoDB', status: 'ok', pingMs: 12, message: null }, off('Redis'), off('Kafka')],
    providers: ['Maps and routing', 'SMS and OTP', 'Email', 'Push notifications', 'File storage'].map(off),
    jobs: ['Request-expiry timers', 'Document-expiry reminders', 'Cleanup of old location data'].map(off),
    live: { connections: 3, snapshotIntervalSeconds: 7 },
    targets: [
      { key: 'admin_api_p95', label: 'Admin API response time, 95th percentile', target: 'under 3 seconds', measured: true, valueMs: 95, ok: true },
      { key: 'search_p95', label: 'Search response time, 95th percentile (NFR-01)', target: 'under 3 seconds', measured: false, valueMs: null, ok: null },
      { key: 'live_delivery', label: 'Live location delivered (NFR-02)', target: 'within 2 seconds', measured: false, valueMs: null, ok: null },
      { key: 'availability', label: 'Availability (NFR-04)', target: '99 percent', measured: false, valueMs: null, ok: null },
    ],
    requests: { windowMinutes: 15, count: 212 },
    alerts: state.alerts,
    errors: [{ time: new Date(Date.now() - 10 * 60e3).toISOString(), method: 'GET', route: '/admin/rides/:id', status: 500 }],
    maintenance: state.maintenance,
  };
}

export const systemHandlers = [
  http.get(`${API}/admin/system/health`, () => ok(snapshot())),

  http.patch(`${API}/admin/system/maintenance`, async ({ request }) => {
    const b = await request.json();
    if (typeof b.reason !== 'string' || b.reason.trim().length < 5) return fail(400, 'VALIDATION_ERROR', 'A reason of 5 to 300 characters is required.');
    if (b.enabled && !String(b.message || '').trim()) return fail(400, 'VALIDATION_ERROR', 'Enter the message the apps will show (up to 200 characters).');
    state.maintenance = {
      enabled: b.enabled, message: b.enabled ? b.message : '', returnAt: b.enabled ? b.returnAt || null : null,
      updatedAt: new Date().toISOString(), updatedBy: 'Dev Admin',
    };
    return ok(state.maintenance);
  }),

  http.post(`${API}/admin/system/alerts/:id/ack`, ({ params }) => {
    const alert = state.alerts.find((a) => a.id === params.id && !a.acknowledgedAt);
    if (!alert) return fail(404, 'NOT_FOUND', 'Alert not found, already acknowledged or already resolved.');
    alert.acknowledgedAt = new Date().toISOString();
    alert.acknowledgedBy = 'Dev Admin';
    return ok({ ok: true });
  }),
];
