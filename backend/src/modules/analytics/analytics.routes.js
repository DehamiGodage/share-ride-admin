import express from 'express';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { User } from '../users/users.model.js';
import { Booking, Ride } from '../rides/rides.model.js';
import { parseDate } from '../rides/rides.routes.js';
import { reportCsv, reportPdf } from './reportExport.js';

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const VALID_TABS = ['growth', 'supply', 'demand', 'marketplace', 'quality', 'geography', 'fares'];

// Privacy rule: groups smaller than 5 are hidden (returned as null)
export function suppressSmallGroup(count) {
  if (typeof count !== 'number') return null;
  if (count > 0 && count < 5) return null;
  return count;
}

const COLOMBO_OFFSET = 330 * 60 * 1000;
const MAX_DAYS = 366;
const dateKey = date => new Date(new Date(date).getTime() + COLOMBO_OFFSET).toISOString().slice(0, 10);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const percent = (count, total) => total ? `${(count / total * 100).toFixed(1)}%` : '0%';
const hidden = count => count > 0 && count < 5;
const safeCount = count => suppressSmallGroup(count) ?? '<5';
const safeRate = (count, total) => hidden(count) || hidden(total - count) || hidden(total) ? '<5' : percent(count, total);
const safeValue = (value, count) => hidden(count) ? '<5' : value;

function dayLabels(fromDate, toDate) {
  const labels = [];
  for (let time = fromDate.getTime(); time <= toDate.getTime(); time += DAY) labels.push(dateKey(time));
  return labels;
}

function parseWindow(query) {
  const today = parseDate(dateKey(Date.now()), 'today');
  const from = parseDate(query.from, 'from') || new Date(today.getTime() - 6 * DAY);
  const toDay = parseDate(query.to, 'to') || today;
  const to = new Date(toDay.getTime() + DAY - 1);
  if (from > to) throw httpError(400, 'VALIDATION_ERROR', 'from must be on or before to');
  if (to - from >= MAX_DAYS * DAY) throw httpError(400, 'VALIDATION_ERROR', 'Date range cannot exceed 366 days');
  return {
    from, to, compare: query.compare === 'true',
    route: typeof query.route === 'string' ? query.route.trim().slice(0, 100) : '',
    city: typeof query.city === 'string' ? query.city.trim().slice(0, 80) : '',
  };
}

function rideFilterFromWindow({ from, to, route, city }) {
  const parts = [{ departureAt: { $gte: from, $lte: to } }];
  if (route) {
    const [a, b] = route.split('-').map(x => x.trim());
    if (!a || !b) throw httpError(400, 'VALIDATION_ERROR', 'route must contain origin and destination');
    const origin = new RegExp(`^${escapeRegex(a)}$`, 'i');
    const destination = new RegExp(`^${escapeRegex(b)}$`, 'i');
    parts.push({ $or: [{ from: origin, to: destination }, { from: destination, to: origin }] });
  }
  if (city) {
    const rx = new RegExp(`^${escapeRegex(city)}$`, 'i');
    parts.push({ $or: [{ from: rx }, { to: rx }] });
  }
  return parts.length === 1 ? parts[0] : { $and: parts };
}

function distribution(items, labelFor) {
  const counts = new Map();
  for (const item of items) {
    const label = labelFor(item);
    if (label != null && label !== '') counts.set(label, (counts.get(label) || 0) + 1);
  }
  return [...counts].filter(([, value]) => value >= 5).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

async function buildCurrentTab(tab, opts) {
  const { from, to } = opts;
  const labels = dayLabels(from, to);
  const rideQuery = rideFilterFromWindow(opts);
  const bookingQuery = { requestedAt: { $gte: from, $lte: to } };

  const rides = await Ride.find(rideQuery).lean();
  if (opts.route || opts.city) bookingQuery.rideId = { $in: rides.map(r => r._id) };
  const [users, bookings] = await Promise.all([
    tab === 'growth' ? User.find({ createdAt: { $gte: from, $lte: to } }).select('createdAt emailVerified role').lean() : [],
    Booking.find(bookingQuery).lean(),
  ]);

  const bucketCounts = (items, dateField) => {
    const map = Object.fromEntries(labels.map((l) => [l, 0]));
    for (const item of items) {
      const d = item[dateField] ? dateKey(item[dateField]) : null;
      if (d && Object.hasOwn(map, d)) map[d] += 1;
    }
    return labels.map((l) => suppressSmallGroup(map[l]));
  };

  switch (tab) {
    case 'growth': {
      if (opts.route || opts.city) return { kpis: [{ label: 'Growth data', value: 'Unavailable for route/city filters' }] };
      const totalReg = users.length;
      const emailVerified = users.filter((u) => u.emailVerified).length;
      const drivers = users.filter((u) => u.role === 'driver').length;
      return {
        kpis: [
          { label: 'New sign-ups', value: safeCount(totalReg) },
          { label: 'Email verified', value: suppressSmallGroup(emailVerified) ?? '<5' },
          { label: 'New driver accounts', value: suppressSmallGroup(drivers) ?? '<5' },
        ],
        signupsPerDay: {
          labels,
          series: [{ name: 'Sign-ups', type: 'bar', data: bucketCounts(users, 'createdAt') }],
        },
        verificationFunnel: [
          { label: 'Registered', value: suppressSmallGroup(totalReg) },
          { label: 'Email verified', value: suppressSmallGroup(emailVerified) },
        ],
        driverFunnel: [],
        unavailable: ['Driver application and mobile OTP verification history is unavailable.'],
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
          { label: 'Rides published', value: safeCount(rides.length) },
          { label: 'Seats offered', value: safeValue(seatsOffered, rides.length) },
          { label: 'Avg price / seat', value: safeValue(`Rs. ${avgPrice.toLocaleString('en-US')}`, rides.length) },
          { label: 'Routes covered', value: safeValue(routesCovered, rides.length) },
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
      const accRate = safeRate(accepted, bookings.length);
      const ijShare = safeRate(instantJoin, bookings.length);
      const responseBuckets = [
        { label: '< 2 min', value: bookings.filter((b) => b.driverResponseSeconds != null && b.driverResponseSeconds < 120).length },
        { label: '2 – 15 min', value: bookings.filter((b) => b.driverResponseSeconds >= 120 && b.driverResponseSeconds < 900).length },
        { label: '> 15 min', value: bookings.filter((b) => b.driverResponseSeconds >= 900).length },
      ].filter((b) => b.value === 0 || b.value >= 5);

      return {
        kpis: [
          { label: 'Booking requests', value: safeCount(bookings.length) },
          { label: 'Acceptance rate', value: accRate },
          { label: 'Instant Join share', value: ijShare },
        ],
        searchesPerDay: {
          labels,
          series: [{ name: 'Booking requests', type: 'bar', data: bucketCounts(bookings, 'requestedAt') }],
        },
        responseTimeDist: responseBuckets,
        unmetDemand: [],
        unavailable: ['Search and unmet demand telemetry is not available from the ride service.'],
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
          { label: 'Avg seat fill rate', value: safeValue(fillRate, rides.length) },
          { label: 'Cancellation rate', value: safeRate(cancelled.length, bookings.length) },
          { label: 'No-show rate', value: safeRate(noShow, bookings.length) },
          { label: 'Request expiry rate', value: safeRate(expired, bookings.length) },
        ],
        fillHeat: makeFillHeat(rides),
        cancellationsByWho: byParty,
        cancellationReasons: distribution(cancelled, b => b.cancelledBy === 'admin' ? 'Admin cancellation' : b.cancelledBy ? `${b.cancelledBy} cancellation` : 'Unknown'),
      };
    }

    case 'quality': {
      const sosCount = rides.filter((r) => r.hasSos).length;
      const reportsCount = rides.reduce((s, r) => s + (r.linkedReports?.length || 0), 0);
      return {
        kpis: [
          { label: 'Reports / 1,000 rides', value: hidden(reportsCount) || hidden(rides.length) ? '<5' : rides.length ? ((reportsCount / rides.length) * 1000).toFixed(1) : '0' },
          { label: 'SOS alerts', value: suppressSmallGroup(sosCount) ?? '<5 (hidden)' },
        ],
        ratingDistribution: distribution(rides.flatMap(r => r.linkedRatings || []), rating => Number.isFinite(rating.score) ? String(rating.score) : null),
        sosResponseTrend: { labels, series: [] },
        unavailable: ['SOS acknowledgement timestamps are unavailable.'],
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
          bookings: suppressSmallGroup(x.bookings),
          avgFare: `Rs. ${Math.round(x.fareSum / x.rides).toLocaleString('en-US')}`,
          fillRate: x.seatsTotal ? `${Math.round((x.seatsBooked / x.seatsTotal) * 100)}%` : '0%',
        }));
      return {
        originDestHeat: makeOriginDestHeat(rides),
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
            value: safeValue(`Rs. ${estVolume.toLocaleString('en-US')}`, completed.length),
            hint: 'Cash in Phase 1 — sum of completed booking fares',
          },
          { label: 'Completed bookings', value: suppressSmallGroup(completed.length) ?? '<5' },
        ],
        fareDistribution: {
          labels: buckets.map((b) => b.label),
          series: [{ name: 'Completed bookings', type: 'bar', data: buckets.map((b) => suppressSmallGroup(b.count)) }],
        },
        recommendedVsSet: { labels, series: ['Recommended midpoint', 'Driver-set fare'].map((name, i) => ({ name, type: 'line', data: labels.map(label => { const daily = rides.filter(r => dateKey(r.departureAt) === label && r.recommendedRange?.max > 0); return daily.length >= 5 ? Math.round(mean(daily.map(r => i ? r.pricePerSeat : (r.recommendedRange.min + r.recommendedRange.max) / 2))) : null; }) })) },
      };
    }

    default:
      throw httpError(400, 'VALIDATION_ERROR', `Unknown analytics tab "${tab}"`);
  }
}

function makeFillHeat(rides) {
  const rows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const cols = ['00-06h', '06-12h', '12-18h', '18-24h'];
  const groups = rows.map(() => cols.map(() => []));
  for (const ride of rides) {
    const date = new Date(new Date(ride.departureAt).getTime() + COLOMBO_OFFSET);
    groups[(date.getUTCDay() + 6) % 7]?.[Math.floor(date.getUTCHours() / 6)]?.push(ride);
  }
  return { rows, cols, values: groups.map(row => row.map(group => {
    if (group.length < 5) return null;
    const seats = group.reduce((sum, r) => sum + (r.seatsTotal || 0), 0);
    return seats ? Math.round(group.reduce((sum, r) => sum + (r.seatsBooked || 0), 0) / seats * 100) : null;
  })) };
}

function makeOriginDestHeat(rides) {
  const rows = distribution(rides, r => r.from).map(item => item.label).sort();
  const cols = distribution(rides, r => r.to).map(item => item.label).sort();
  return { rows, cols, values: rows.map(from => cols.map(to => suppressSmallGroup(rides.filter(r => r.from === from && r.to === to).length))) };
}

export async function buildAnalyticsTab(tab, opts) {
  const current = await buildCurrentTab(tab, opts);
  if (!opts.compare) return current;
  const duration = opts.to.getTime() - opts.from.getTime() + 1;
  const previous = await buildCurrentTab(tab, { ...opts, compare: false, from: new Date(opts.from.getTime() - duration), to: new Date(opts.from.getTime() - 1) });
  for (const [key, value] of Object.entries(current)) {
    if (Array.isArray(value?.series) && previous[key]?.series) {
      value.series = [...value.series, ...previous[key].series.map(series => ({ ...series, name: `${series.name} (previous)`, type: 'line', dashed: true }))];
    }
  }
  current.kpis = (current.kpis || []).map(kpi => {
    const prior = previous.kpis?.find(item => item.label === kpi.label)?.value;
    return typeof kpi.value === 'number' && typeof prior === 'number' && prior > 0 ? { ...kpi, change: Number(((kpi.value - prior) / prior * 100).toFixed(1)) } : kpi;
  });
  return current;
}

const REFRESH_MS = 15 * 60 * 1000;
let scheduledSnapshot = null;

export function startAnalyticsRefresh() {
  let refreshing = false;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const opts = parseWindow({});
      const entries = await Promise.all(VALID_TABS.map(async tab => [tab, await buildAnalyticsTab(tab, opts)]));
      scheduledSnapshot = { key: `${dateKey(opts.from)}:${dateKey(opts.to)}`, updatedAt: new Date().toISOString(), tabs: Object.fromEntries(entries) };
    } catch (error) {
      console.warn('[analytics] Refresh failed:', error.message);
    } finally {
      refreshing = false;
    }
  }
  const timer = setInterval(refresh, REFRESH_MS);
  timer.unref();
  void refresh();
  return () => clearInterval(timer);
}

async function loadAnalyticsTab(tab, opts) {
  const key = `${dateKey(opts.from)}:${dateKey(opts.to)}`;
  if (!opts.route && !opts.city && !opts.compare && scheduledSnapshot?.key === key && Date.now() - Date.parse(scheduledSnapshot.updatedAt) <= REFRESH_MS) {
    return scheduledSnapshot.tabs[tab];
  }
  return buildAnalyticsTab(tab, opts);
}

// GET /admin/analytics/overview (P03 + P21)
router.get('/overview', requirePermission('analytics', 'view'), async (req, res, next) => {
  try {
    const opts = parseWindow(req.query);
    const [growth, supply, demand, marketplace] = await Promise.all([
      loadAnalyticsTab('growth', opts),
      loadAnalyticsTab('supply', opts),
      loadAnalyticsTab('demand', opts),
      loadAnalyticsTab('marketplace', opts),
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
    const data = await loadAnalyticsTab(tab, opts);

    if (req.query.format === 'csv') {
      res.type('text/csv').attachment(`analytics-${tab}.csv`);
      return res.send(reportCsv(data));
    }
    if (req.query.format === 'pdf') {
      const pdf = await reportPdf(data, tab, opts);
      res.type('application/pdf').attachment(`analytics-${tab}.pdf`);
      return res.send(pdf);
    }
    if (req.query.format && req.query.format !== 'json') throw httpError(400, 'VALIDATION_ERROR', 'Unknown export format');

    return res.json({ data });
  } catch (err) {
    return next(err);
  }
});

export default router;
