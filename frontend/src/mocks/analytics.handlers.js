import { http, HttpResponse } from 'msw';
import { API } from './api.js';

const suppressSmall = (n) => (typeof n === 'number' && n > 0 && n < 5 ? null : n);

function buildTabData(tab, { compare = false, route = '', city = '' }) {
  const factor = route ? 0.45 : city ? 0.65 : 1;
  const s = (v) => Math.max(5, Math.round(v * factor));
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  switch (tab) {
    case 'growth':
      return {
        kpis: [
          { label: 'New sign-ups', value: s(318), change: 11.4, spark: [32, 38, 44, 41, 52, 59, 52] },
          { label: 'Weekly active users', value: s(2480), change: 6.2, spark: [2100, 2220, 2310, 2400, 2480] },
          { label: 'Monthly active users', value: s(7940), change: 9.8, spark: [6800, 7100, 7500, 7940] },
        ],
        signupsPerDay: {
          labels,
          series: [
            { name: 'Sign-ups', type: 'bar', data: [34, 41, 46, 39, 54, 58, 46].map(s) },
            ...(compare ? [{ name: 'Previous period', type: 'line', dashed: true, data: [29, 35, 38, 36, 45, 49, 41].map(s) }] : []),
          ],
        },
        verificationFunnel: [
          { label: 'Registered', value: s(318) },
          { label: 'Mobile OTP verified', value: s(294) },
          { label: 'Email verified', value: s(246) },
        ],
        driverFunnel: [
          { label: 'Submitted', value: s(64) },
          { label: 'Under review', value: s(48) },
          { label: 'Approved', value: s(37) },
        ],
      };

    case 'supply':
      return {
        kpis: [
          { label: 'Rides published', value: s(412), change: 8.5, spark: [48, 52, 58, 61, 64, 68, 61] },
          { label: 'Seats offered', value: s(1390), change: 7.1 },
          { label: 'Avg price / seat', value: 'Rs. 1,140', change: 2.3 },
          { label: 'Routes covered', value: route ? 1 : city ? 6 : 24, change: 4.0 },
        ],
        ridesPerDay: {
          labels,
          series: [
            { name: 'Published rides', type: 'bar', data: [48, 52, 58, 61, 64, 68, 61].map(s) },
            { name: 'Seats offered (÷10)', type: 'line', data: [16, 17, 19, 21, 22, 23, 21].map(s) },
            ...(compare ? [{ name: 'Previous rides', type: 'line', dashed: true, data: [44, 48, 51, 55, 58, 62, 57].map(s) }] : []),
          ],
        },
        seriesShare: [
          { label: 'One-off rides', value: s(248) },
          { label: 'Return trips', value: s(96) },
          { label: 'Repeated commute series', value: s(68) },
        ],
      };

    case 'demand':
      return {
        kpis: [
          { label: 'Searches', value: s(3420), change: 14.2, spark: [410, 440, 490, 470, 520, 560, 530] },
          { label: 'Booking requests', value: s(980), change: 9.4 },
          { label: 'Acceptance rate', value: '84.5%', change: 1.8 },
          { label: 'Instant Join share', value: '31.2%', change: 4.6 },
        ],
        searchesPerDay: {
          labels,
          series: [
            { name: 'Searches', type: 'line', data: [410, 440, 490, 470, 520, 560, 530].map(s) },
            { name: 'Booking requests', type: 'bar', data: [115, 128, 142, 136, 152, 161, 146].map(s) },
          ],
        },
        responseTimeDist: [
          { label: '< 2 min (Instant / fast)', value: s(412) },
          { label: '2 – 15 min', value: s(295) },
          { label: '15 – 60 min', value: s(178) },
          { label: '> 60 min', value: s(95) },
        ],
        unmetDemand: [
          { route: 'Kurunegala → Kandy', searchesWithNoResults: s(118), avgSeatsRequested: 1.8 },
          { route: 'Gampaha → Galle', searchesWithNoResults: s(89), avgSeatsRequested: 1.4 },
          { route: 'Negombo → Kandy', searchesWithNoResults: s(74), avgSeatsRequested: 2.0 },
          { route: 'Matara → Ella', searchesWithNoResults: s(52), avgSeatsRequested: 2.2 },
          { route: 'Kalutara → Ratnapura', searchesWithNoResults: s(31), avgSeatsRequested: 1.5 },
        ],
      };

    case 'marketplace':
      return {
        kpis: [
          { label: 'Avg seat fill rate', value: '74.2%', change: 3.1 },
          { label: 'Cancellation rate', value: '6.8%', change: -1.4, invert: true },
          { label: 'No-show rate', value: '2.1%', change: -0.4, invert: true },
          { label: 'Request expiry rate', value: '8.7%', change: -1.1, invert: true },
          { label: 'Avg pickup detour', value: '1.3 km', change: -4.0, invert: true },
        ],
        fillHeat: {
          rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          cols: ['06h', '09h', '12h', '15h', '18h', '21h'],
          values: [
            [78, 84, 52, 61, 88, 45],
            [74, 80, 49, 58, 85, 42],
            [76, 81, 55, 62, 84, 48],
            [75, 79, 54, 64, 86, 51],
            [82, 86, 63, 74, 93, 66],
            [71, 88, 79, 72, 76, 58],
            [64, 76, 68, 73, 89, null], // null demonstrates < 5 privacy suppression
          ],
        },
        cancellationsByWho: [
          { label: 'Passenger', value: s(39) },
          { label: 'Driver', value: s(21) },
          { label: 'System (expired)', value: s(14) },
          { label: 'Admin', value: suppressSmall(3) ?? 0 },
        ].filter((x) => x.value >= 5),
        cancellationReasons: [
          { label: 'Change of travel plans', value: s(28) },
          { label: 'Driver schedule conflict', value: s(17) },
          { label: 'Vehicle issue', value: s(11) },
          { label: 'Weather / road delay', value: s(9) },
        ],
      };

    case 'quality':
      return {
        kpis: [
          { label: 'Avg driver rating', value: '4.78 ★', change: 0.8 },
          { label: 'Reports / 1,000 rides', value: '4.2', change: -9.5, invert: true },
          { label: 'SOS alerts', value: '2 (suppressed breakdown < 5)', hint: 'Median ack: 54 s' },
          { label: 'Repeat offenders (3+)', value: 7, change: -12.0, invert: true },
        ],
        ratingDistribution: [
          { label: '5 stars', value: s(612) },
          { label: '4 stars', value: s(218) },
          { label: '3 stars', value: s(54) },
          { label: '2 stars', value: s(16) },
          { label: '1 star', value: s(9) },
        ],
        sosResponseTrend: {
          labels,
          series: [
            { name: 'Median ack time (sec)', type: 'line', data: [68, 62, 59, 54, 51, 49, 54] },
          ],
        },
      };

    case 'geography':
      return {
        originDestHeat: {
          rows: ['Colombo', 'Kandy', 'Galle', 'Matara', 'Negombo'],
          cols: ['Colombo', 'Kandy', 'Galle', 'Matara', 'Negombo'],
          values: [
            [null, 142, 118, 84, 62],
            [138, null, 18, 9, 14],
            [115, 16, null, 58, 12],
            [82, 8, 54, null, null],
            [59, 15, 11, null, null],
          ],
        },
        routesTable: [
          { route: 'Colombo ↔ Kandy', rides: s(142), bookings: s(389), avgFare: 'Rs. 980', fillRate: '81%' },
          { route: 'Matara ↔ Colombo', rides: s(118), bookings: s(312), avgFare: 'Rs. 1,250', fillRate: '77%' },
          { route: 'Galle ↔ Colombo', rides: s(96), bookings: s(254), avgFare: 'Rs. 1,050', fillRate: '74%' },
          { route: 'Colombo ↔ Anuradhapura', rides: s(64), bookings: s(148), avgFare: 'Rs. 1,550', fillRate: '69%' },
          { route: 'Negombo ↔ Galle', rides: s(41), bookings: s(94), avgFare: 'Rs. 1,180', fillRate: '66%' },
        ],
      };

    case 'fares':
      return {
        kpis: [
          { label: 'Estimated cost-shared volume (Estimate)', value: `Rs. ${(s(842000)).toLocaleString('en-US')}`, change: 10.2, hint: 'Cash in Phase 1 — sum of completed booking fares' },
          { label: 'Median fare / seat', value: 'Rs. 1,050', change: 1.5 },
          { label: 'Within recommended range', value: '86.4%', change: 2.1 },
          { label: 'Avg rounding effect', value: '+Rs. 4', hint: 'Nearest Rs. 10 (BR-13)' },
        ],
        fareDistribution: {
          labels: ['<500', '500–790', '800–1090', '1100–1390', '1400–1690', '1700+'],
          series: [
            { name: 'Completed bookings', type: 'bar', data: [48, 162, 284, 219, 118, 54].map(s) },
          ],
        },
        recommendedVsSet: {
          labels,
          series: [
            { name: 'Recommended avg (Rs.)', type: 'line', data: [1080, 1100, 1090, 1110, 1130, 1120, 1110] },
            { name: 'Driver-set avg (Rs.)', type: 'line', color: '#f59e0b', data: [1120, 1140, 1120, 1150, 1180, 1170, 1140] },
          ],
        },
      };

    default:
      return {};
  }
}

export const analyticsHandlers = [
  // GET /admin/analytics/overview (P03 + P21 summary)
  http.get(`${API}/admin/analytics/overview`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const compare = p.get('compare') === 'true';
    const route = p.get('route') || '';
    const city = p.get('city') || '';
    return HttpResponse.json({
      data: {
        growth: buildTabData('growth', { compare, route, city }),
        supply: buildTabData('supply', { compare, route, city }),
        demand: buildTabData('demand', { compare, route, city }),
        marketplace: buildTabData('marketplace', { compare, route, city }),
        updatedAt: new Date().toISOString(),
      },
    });
  }),

  // GET /admin/analytics/:tab (P21)
  http.get(`${API}/admin/analytics/:tab`, ({ params, request }) => {
    const p = new URL(request.url).searchParams;
    const compare = p.get('compare') === 'true';
    const route = p.get('route') || '';
    const city = p.get('city') || '';
    const data = buildTabData(params.tab, { compare, route, city });
    if (p.get('format') === 'csv') {
      const rows = [['Section', 'Metric', 'Value']];
      for (const [section, value] of Object.entries(data)) {
        if (Array.isArray(value)) for (const item of value) for (const [key, metric] of Object.entries(item)) {
          if (key !== 'label' && !Array.isArray(metric)) rows.push([section, `${item.label || item.route || ''} ${key}`, metric]);
        }
        else if (value?.series) for (const series of value.series) value.labels.forEach((label, i) => rows.push([section, `${label} ${series.name}`, series.data[i]]));
        else if (value?.values) value.rows.forEach((row, ri) => value.cols.forEach((col, ci) => rows.push([section, `${row} / ${col}`, value.values[ri][ci]])));
      }
      const csv = rows.map(row => row.map(v => `"${String(v ?? '<5').replace(/"/g, '""')}"`).join(',')).join('\r\n');
      return new HttpResponse(csv, { headers: { 'Content-Type': 'text/csv' } });
    }
    return HttpResponse.json({ data });
  }),
];
