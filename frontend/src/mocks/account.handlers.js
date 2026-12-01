import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const ok = (data) => HttpResponse.json({ data });
const fail = (status, code, message) => HttpResponse.json({ error: { code, message } }, { status });

// The mock accepts this password and the code 123456
const PASSWORD = 'correct-password-1';

const state = {
  account: {
    id: 'ADM-1', name: 'Dev Admin', email: 'dev@shareride.lk', role: 'super_admin', photoUrl: null,
    twoFactorEnabled: true, backupCodesRemaining: 7,
    alertPreferences: { sos: true, newApplications: true, reportsAssigned: true, systemAlerts: false },
    timeZone: 'Asia/Colombo', language: 'en', lastLoginAt: new Date().toISOString(),
  },
  sessions: [
    { id: 's1', device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36', ip: '203.94.10.5', signedInAt: new Date(Date.now() - 3600e3).toISOString(), lastSeenAt: new Date().toISOString(), current: true },
    { id: 's2', device: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', ip: '112.134.8.20', signedInAt: new Date(Date.now() - 86400e3).toISOString(), lastSeenAt: new Date(Date.now() - 7200e3).toISOString(), current: false },
  ],
};

const QR = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="white"/><rect x="20" y="20" width="60" height="60" fill="black"/><rect x="100" y="20" width="60" height="60" fill="black"/><rect x="20" y="100" width="60" height="60" fill="black"/><rect x="100" y="100" width="30" height="30" fill="black"/></svg>')}`;
const newCodes = () => Array.from({ length: 10 }, (_, i) => `a1b2-c3d4-e5f${i}-0a1b`);

export const accountHandlers = [
  http.get(`${API}/admin/account`, () => ok(state.account)),

  http.patch(`${API}/admin/account`, async ({ request }) => {
    const body = await request.json();
    if (body.name !== undefined) state.account.name = body.name;
    if (body.alertPreferences) Object.assign(state.account.alertPreferences, body.alertPreferences);
    if (body.timeZone) state.account.timeZone = body.timeZone;
    if (body.language) state.account.language = body.language;
    return ok(state.account);
  }),

  http.post(`${API}/admin/account/change-password`, async ({ request }) => {
    const { currentPassword } = await request.json();
    return currentPassword === PASSWORD ? ok({ ok: true }) : fail(400, 'VALIDATION_ERROR', 'Your current password is incorrect.');
  }),

  http.post(`${API}/admin/account/2fa/setup`, async ({ request }) => {
    const { currentPassword } = await request.json();
    if (currentPassword !== PASSWORD) return fail(400, 'VALIDATION_ERROR', 'Your current password is incorrect.');
    return ok({ secret: 'JBSWY3DPEHPK3PXP', otpauthUrl: 'otpauth://totp/mock', qrDataUrl: QR });
  }),

  http.post(`${API}/admin/account/2fa/confirm`, async ({ request }) => {
    const { code } = await request.json();
    if (code !== '123456') return fail(400, 'VALIDATION_ERROR', 'That code is not correct. Check your app and try again.');
    state.account.twoFactorEnabled = true;
    state.account.backupCodesRemaining = 10;
    return ok({ backupCodes: newCodes() });
  }),

  http.post(`${API}/admin/account/2fa/backup-codes`, async ({ request }) => {
    const { currentPassword } = await request.json();
    if (currentPassword !== PASSWORD) return fail(400, 'VALIDATION_ERROR', 'Your current password is incorrect.');
    state.account.backupCodesRemaining = 10;
    return ok({ backupCodes: newCodes() });
  }),

  http.get(`${API}/admin/account/sessions`, () =>
    HttpResponse.json({ data: state.sessions, meta: { page: 1, limit: state.sessions.length, total: state.sessions.length } })),

  http.delete(`${API}/admin/account/sessions/:id`, ({ params }) => {
    state.sessions = state.sessions.filter((s) => s.id !== params.id);
    return ok({ ok: true });
  }),
];