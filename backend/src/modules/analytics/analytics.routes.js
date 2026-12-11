import express from 'express';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { User } from '../users/users.model.js';
import { Booking, Ride } from '../rides/rides.model.js';
import { parseDate } from '../rides/rides.routes.js';

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const VALID_TABS = ['growth', 'supply', 'demand', 'marketplace', 'quality', 'geography', 'fares'];

// Privacy rule: groups smaller than 5 are hidden (returned as null)
export function suppressSmallGroup(count) {
  if (typeof count !== 'number') return null;
  if (count > 0 && count < 5) return null;
  return count;
}

function dayLabels(fromDate, toDate) {
  const labels = [];
  const cursor = new Date(fromDate.getTime());
  while (cursor <= toDate && labels.length < 31) {
    labels.push(cursor.toISOString().slice(5, 10));
    cursor.setTime(cursor.getTime() + DAY);
  }
  return labels.length ? labels : [new Date().toISOString().slice(5, 10)];
}

function parseWindow(query) {
  const now = Date.now();
  const from = parseDate(query.from, 'from') || new Date(now - 7 * DAY);
  const toRaw = parseDate(query.to, 'to');
  const to = toRaw ? new Date(toRaw.getTime() + DAY - 1) : new Date(now);
  if (from > to) {
    throw httpError(400, 'VALIDATION_ERROR', 'from must be on or before to');
  }
  return {
    from,
    to,
    compare: query.compare === 'true',
    route: typeof query.route === 'string' ? query.route.trim() : '',
    city: typeof query.city === 'string' ? query.city.trim() : '',
  };
}

function rideFilterFromWindow({ from, to, route, city }) {
  const f = { departureAt: { $gte: from, $lte: to } };
  if (route) {
    const [a, b] = route.split('-').map((x) => x.trim());
    if (a && b) {
      f.$or = [
        { from: new RegExp(a, 'i'), to: new RegExp(b, 'i') },
        { from: new RegExp(b, 'i'), to: new RegExp(a, 'i') },
      ];
    }
  } else if (city) {
    const rx = new RegExp(city, 'i');
    f.$or = [{ from: rx }, { to: rx }];
  }
  return f;
}

export async function buildAnalyticsTab(tab, opts) {
  const { from, to } = opts;
  const labels = dayLabels(from, to);
  const rideQuery = rideFilterFromWindow(opts);
  const bookingQuery = { requestedAt: { $gte: from, $lte: to } };

  const [users, rides, bookings] = await Promise.all([
    User.find({ createdAt: { $gte: from, $lte: to } }).select('createdAt emailVerified role').lean(),
    Ride.find(rideQuery).lean(),
    Booking.find(bookingQuery).lean(),
  ]);

  const bucketCounts = (items, dateField) => {
    const map = Object.fromEntries(labels.map((l) => [l, 0]));
    for (const item of items) {
      const d = item[dateField] ? new Date(item[dateField]).toISOString().slice(5, 10) : null;
      if (d && Object.hasOwn(map, d)) map[d] += 1;
    }
    return labels.map((l) => map[l]);
  };

  switch (tab) {
    case 'growth': {
      const totalReg = users.length;
      const emailVerified = users.filter((u) => u.emailVerified).length;
      const drivers = users.filter((u) => u.role === 'driver').length;
      return {
        kpis: [
          { label: 'New sign-ups', value: totalReg },
          { label: 'Email verified', value: suppressSmallGroup(emailVerified) ?? '<5' },
          { label: 'New driver accounts', value: suppressSmallGroup(drivers) ?? '<5' },
        ],
        signupsPerDay: {
          labels,
          series: [{ name: 'Sign-ups', type: 'bar', data: bucketCounts(users, 'createdAt') }],
        },
        verificationFunnel: [
          { label: 'Registered', value: totalReg },
          { label: 'Mobile OTP verified', value: totalReg },
          { label: 'Email verified', value: emailVerified },
        ],
        driverFunnel: [
          { label: 'Submitted', value: drivers },
          { label: 'Under review', value: drivers },
          { label: 'Approved', value: drivers },
        ],
      };
    }

    case 'supply': {
      const seatsOffered = rides.reduce((sum, r) => sum + (r.seatsTotal || 0), 0);
      const avgPrice = rides.length
        ? Math.round(rides.reduce((sum, r) => sum + (r.pricePerSeat || 0), 0) / rides.length)
        : 0;
      const routesCovered = new Set(rides.map((r) => `${r.from}-${r.to}`)).size;
      const seriesCount = rides.filter((r) => r.isSeries).length;
      const oneOff = rides.length - seriesCount;
      return {
        kpis: [
          { label: 'Rides published', value: rides.length },
          { label: 'Seats offered', value: seatsOffered },
          { label: 'Avg price / seat', value: `Rs. ${avgPrice.toLocaleString('en-US')}` },
          { label: 'Routes covered', value: routesCovered },
        ],
        ridesPerDay: {
          labels,
          series: [{ name: 'Published rides', type: 'bar', data: bucketCounts(rides, 'departureAt') }],
        },
        seriesShare: [
          { label: 'One-off rides', value: suppressSmallGroup(oneOff) ?? 0 },
          { label: 'Return / repeated series', value: suppressSmallGroup(seriesCount) ?? 0 },
        ].filter((x) => x.value >= 5),
      };
    }

    case 'demand': {
      const accepted = bookings.filter((b) => ['accepted', 'picked_up', 'completed'].includes(b.status)).length;
      const instantJoin = bookings.filter((b) => b.mode === 'instant_join').length;
      const accRate = bookings.length ? `${((accepted / bookings.length) * 100).toFixed(1)}%` : '0%';
      const ijShare = bookings.length ? `${((instantJoin / bookings.length) * 100).toFixed(1)}%` : '0%';
      const responseBuckets = [
        { label: '< 2 min', value: bookings.filter((b) => b.driverResponseSeconds != null && b.driverResponseSeconds < 120).length },
        { label: '2 – 15 min', value: bookings.filter((b) => b.driverResponseSeconds >= 120 && b.driverResponseSeconds < 900).length },
        { label: '> 15 min', value: bookings.filter((b) => b.driverResponseSeconds >= 900).length },
      ].filter((b) => b.value === 0 || b.value >= 5);

      return {
        kpis: [
          { label: 'Booking requests', value: bookings.length },
          { label: 'Acceptance rate', value: accRate },
          { label: 'Instant Join share', value: ijShare },
        ],
        searchesPerDay: {
          labels,
          series: [{ name: 'Booking requests', type: 'bar', data: bucketCounts(bookings, 'requestedAt') }],
        },
        responseTimeDist: responseBuckets,
        unmetDemand: [],
      };
    }

    case 'marketplace': {
      const totalSeats = rides.reduce((s, r) => s + (r.seatsTotal || 0), 0);
      const bookedSeats = rides.reduce((s, r) => s + (r.seatsBooked || 0), 0);
      const fillRate = totalSeats ? `${((bookedSeats / totalSeats) * 100).toFixed(1)}%` : '0%';
      const cancelled = bookings.filter((b) => b.status === 'cancelled');
      const noShow = bookings.filter((b) => b.status === 'no_show').length;
      const expired = bookings.filter((b) => b.status === 'expired').length;
      const byParty = ['passenger', 'driver', 'system', 'admin']
        .map((p) => ({ label: p, value: suppressSmallGroup(cancelled.filter((b) => b.cancelledBy === p).length) || 0 }))
        .filter((x) => x.value >= 5);

      return {
        kpis: [
          { label: 'Avg seat fill rate', value: fillRate },
          { label: 'Cancellation rate', value: bookings.length ? `${((cancelled.length / bookings.length) * 100).toFixed(1)}%` : '0%' },
          { label: 'No-show rate', value: bookings.length ? `${((noShow / bookings.length) * 100).toFixed(1)}%` : '0%' },
          { label: 'Request expiry rate', value: bookings.length ? `${((expired / bookings.length) * 100).toFixed(1)}%` : '0%' },
        ],
        fillHeat: { rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], cols: ['06h', '12h', '18h'], values: Array.from({ length: 7 }, () => [null, null, null]) },
        cancellationsByWho: byParty,
        cancellationReasons: [],
      };
    }

    case 'quality': {
      const sosCount = rides.filter((r) => r.hasSos).length;
      const reportsCount = rides.reduce((s, r) => s + (r.linkedReports?.length || 0), 0);
      return {
        kpis: [
          { label: 'Reports / 1,000 rides', value: rides.length ? ((reportsCount / rides.length) * 1000).toFixed(1) : '0' },
          { label: 'SOS alerts', value: suppressSmallGroup(sosCount) ?? '<5 (hidden)' },
        ],
        ratingDistribution: [],
        sosResponseTrend: { labels, series: [{ name: 'SOS alerts', type: 'line', data: labels.map(() => 0) }] },
      };
    }

    case 'geography': {
      const routeMap = new Map();
      for (const r of rides) {
        const key = `${r.from} ↔ ${r.to}`;
        const cur = routeMap.get(key) || { route: key, rides: 0, bookings: 0, fareSum: 0, seatsTotal: 0, seatsBooked: 0 };
        cur.rides += 1;
        cur.bookings += r.bookingsCount || 0;
        cur.fareSum += r.pricePerSeat || 0;
        cur.seatsTotal += r.seatsTotal || 0;
        cur.seatsBooked += r.seatsBooked || 0;
        routeMap.set(key, cur);
      }
      const routesTable = [...routeMap.values()]
        .filter((x) => x.rides >= 5)
        .map((x) => ({
          route: x.route,
          rides: x.rides,
          bookings: x.bookings,
          avgFare: `Rs. ${Math.round(x.fareSum / x.rides).toLocaleString('en-US')}`,
          fillRate: x.seatsTotal ? `${Math.round((x.seatsBooked / x.seatsTotal) * 100)}%` : '0%',
        }));
      return {
        originDestHeat: { rows: [], cols: [], values: [] },
        routesTable,
      };
    }

    case 'fares': {
      const completed = bookings.filter((b) => b.status === 'completed');
      const estVolume = completed.reduce((s, b) => s + (b.fareTotal || 0), 0);
      const buckets = [
        { label: '<500', count: completed.filter((b) => b.farePerSeat < 500).length },
        { label: '500–990', count: completed.filter((b) => b.farePerSeat >= 500 && b.farePerSeat < 1000).length },
        { label: '1000–1490', count: completed.filter((b) => b.farePerSeat >= 1000 && b.farePerSeat < 1500).length },
        { label: '1500+', count: completed.filter((b) => b.farePerSeat >= 1500).length },
      ];
      return {
        kpis: [
          {
            label: 'Estimated cost-shared volume (Estimate)',
            value: `Rs. ${estVolume.toLocaleString('en-US')}`,
            hint: 'Cash in Phase 1 — sum of completed booking fares',
          },
          { label: 'Completed bookings', value: suppressSmallGroup(completed.length) ?? '<5' },
        ],
        fareDistribution: {
          labels: buckets.map((b) => b.label),
          series: [{ name: 'Completed bookings', type: 'bar', data: buckets.map((b) => suppressSmallGroup(b.count) ?? 0) }],
        },
        recommendedVsSet: { labels, series: [] },
      };
    }

    default:
      throw httpError(400, 'VALIDATION_ERROR', `Unknown analytics tab "${tab}"`);
  }
}

// GET /admin/analytics/overview (P03 + P21)
router.get('/overview', requirePermission('analytics', 'view'), async (req, res, next) => {
  try {
    const opts = parseWindow(req.query);
    const [growth, supply, demand, marketplace] = await Promise.all([
      buildAnalyticsTab('growth', opts),
      buildAnalyticsTab('supply', opts),
      buildAnalyticsTab('demand', opts),
      buildAnalyticsTab('marketplace', opts),
    ]);
    res.json({
      data: { growth, supply, demand, marketplace, updatedAt: new Date().toISOString() },
    });
  } catch (err) {
    next(err);
  }
});

// GET /admin/analytics/:tab (P21)
router.get('/:tab', requirePermission('analytics', 'view'), async (req, res, next) => {
  try {
    const { tab } = req.params;
    if (!VALID_TABS.includes(tab)) {
      throw httpError(400, 'VALIDATION_ERROR', `tab must be one of ${VALID_TABS.join(', ')}`);
    }
    const opts = parseWindow(req.query);
    const data = await buildAnalyticsTab(tab, opts);

    if (req.query.format === 'csv') {
      const rows = (data.kpis || []).map((k) => `"${String(k.label).replace(/"/g, '""')}","${String(k.value).replace(/"/g, '""')}"`);
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="analytics-${tab}.csv"`);
      return res.send(`Metric,Value\n${rows.join('\n')}`);
    }

    return res.json({ data });
  } catch (err) {
    return next(err);
  }
});

export default router;
