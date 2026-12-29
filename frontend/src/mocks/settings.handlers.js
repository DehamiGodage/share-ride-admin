import { http, HttpResponse } from 'msw';

const settings= [
  {
    key: 'base_fare',
    label: 'Base fare',
    area: 'Pricing',
    description: 'Starting price of a ride',
    value: { amount: 150 },
    fields: [{ key: 'amount', label: 'Amount', type: 'number', unit: 'Rs.', min: 0, max: 1000 }],
    version: 1,
  },
  {
    key: 'max_seats',
    label: 'Maximum seats',
    area: 'Rules',
    description: 'Seats a driver can offer',
    value: { seats: 4 },
    fields: [{ key: 'seats', label: 'Seats', type: 'number', integer: true, min: 1, max: 8 }],
    version: 1,
  },
];

const history = {}; // changes for each setting, newest first

const find = (key) => settings.find((s) => s.key === key);
const fail = (status, message) =>
  HttpResponse.json({ error: { code: 'ERROR', message } }, { status });

function change(setting, value, reason, applyAt) {
  const now = new Date().toISOString();
  setting.version += 1;

  history[setting.key] = [
    {
      version: setting.version,
      changedAt: now,
      changedBy: 'Test Admin',
      oldValue: setting.value,
      newValue: value,
      reason,
      status: applyAt ? 'scheduled' : 'applied',
      applyAt,
    },
    ...(history[setting.key] || []),
  ];

  if (applyAt) {
    setting.pending = { value, applyAt };
  } else {
    setting.value = value;
    setting.updatedAt = now;
    setting.updatedBy = 'Test Admin';
  }
}

export const settingsHandlers = [
  http.get('*/admin/settings', () => HttpResponse.json({ data: settings })),

  http.get('*/admin/settings/:key/history', ({ params }) =>
    HttpResponse.json({ data: history[params.key] || [] })
  ),

  http.get('*/admin/settings/:key/impact', () =>
    HttpResponse.json({ data: { text: '' } })
  ),

  http.patch('*/admin/settings/:key', async ({ params, request }) => {
    const setting = find(params.key);
    if (!setting) return fail(404, 'Setting not found.');

    const body = await request.json();
    if (body.expectedVersion !== setting.version) return fail(409, 'Version conflict.');

    change(setting, body.value, body.reason, body.applyAt);
    return HttpResponse.json({ data: setting });
  }),

  http.post('*/admin/settings/:key/revert', async ({ params, request }) => {
    const setting = find(params.key);
    const body = await request.json();
    const row = history[params.key]?.find((r) => r.version === body.version);
    if (!setting || !row) return fail(404, 'Change not found.');

    row.status = 'reverted';
    change(setting, row.oldValue, body.reason);
    return HttpResponse.json({ data: setting });
  }),
];