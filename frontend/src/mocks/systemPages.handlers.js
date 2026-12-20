// Mock API for P26 System pages. Only used when VITE_USE_MOCKS=true.
//   GET  /public/status            maintenance is OFF, unless you turn it on from the browser console:
//                                    sessionStorage.setItem('mock_maintenance', '1')   (then wait up to a minute, or reload)
//                                    sessionStorage.removeItem('mock_maintenance')      to turn it off again
//   POST /admin/access-requests    always accepted (the real one is limited to 5 per 15 minutes)
import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const on = () => {
  try { return sessionStorage.getItem('mock_maintenance') === '1'; } catch { return false; }
};

export const systemPagesHandlers = [
  http.get(`${API}/public/status`, () => HttpResponse.json({
    data: {
      maintenance: on()
        ? { enabled: true, message: 'We are upgrading the database. Rides and bookings keep working.', returnAt: new Date(Date.now() + 25 * 60000).toISOString() }
        : { enabled: false, message: '', returnAt: null },
    },
  })),
  http.post(`${API}/admin/access-requests`, () => HttpResponse.json({ data: { ok: true } }, { status: 201 })),
];