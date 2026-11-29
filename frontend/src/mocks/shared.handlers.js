import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const AREAS = [
  'dashboard', 'users', 'driver_applications', 'drivers_vehicles', 'rides_bookings', 'live_map',
  'sos_reports', 'ratings', 'notifications', 'pricing_rules', 'content_locations', 'analytics',
  'audit_log', 'system_health', 'admin_accounts',
];
const FULL = { full: true, actions: ['view', 'suspend', 'send', 'full'], scope: null };

export const sharedHandlers = [
  // The mock gives full access. Test the other roles against the real backend.
  http.get(`${API}/admin/me`, ({ request }) =>
    HttpResponse.json({
      user: {
        id: 'USR-0001',
        name: 'Dev Admin',
        email: 'dev@shareride.lk',
        role: request.headers.get('x-dev-role') || 'super_admin',
      },
      permissions: Object.fromEntries(AREAS.map((a) => [a, FULL])),
    })),

  http.get(`${API}/admin/sos/summary`, () =>
    HttpResponse.json({ data: { active: 2, oldestActiveSeconds: 95 } })),
];