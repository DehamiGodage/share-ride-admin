import express from 'express';
import mongoose from 'mongoose';
import { requirePermission, can } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { auditCancellation, cancelBooking, cancellationTransaction } from './cancellation.js';
import { bookingExpiry } from './bookingExpiry.js';
import { Booking, Ride, RideStop, SegmentSeat } from './rides.model.js';

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const COLOMBO_OFFSET = (5 * 60 + 30) * 60 * 1000;
const PAGE_SIZES = [25, 50, 100];
const MAX_OFFSET = 10000;
const TABS = ['published', 'in_progress', 'completed', 'cancelled', 'draft', 'all'];
const SORTABLE = {
  id: 'rideCode',
  driver: 'driverSnapshot.name',
  from: 'from',
  departureAt: 'departureAt',
  seatsBooked: 'seatsBooked',
  pricePerSeat: 'pricePerSeat',
  status: 'status',
  bookingsCount: 'bookingsCount',
  createdAt: 'createdAt',
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseDate(value, name) {
  if (value === undefined || value === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const utcMidnight = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!utcMidnight || utcMidnight.getUTCDate() !== +match[3] || utcMidnight.getUTCMonth() !== +match[2] - 1) {
    throw httpError(400, 'VALIDATION_ERROR', `${name} must be a real date in the form YYYY-MM-DD`);
  }
  return new Date(utcMidnight.getTime() - COLOMBO_OFFSET);
}

export function parsePaging(query) {
  const whole = (value, name, fallback) => {
    if (value === undefined || value === '') return fallback;
    if (!/^\d{1,6}$/.test(String(value)) || Number(value) < 1) {
      throw httpError(400, 'VALIDATION_ERROR', `${name} must be a whole number of 1 or more`);
    }
    return Number(value);
  };
  const limit = whole(query.limit, 'limit', 25);
  if (!PAGE_SIZES.includes(limit)) {
    throw httpError(400, 'VALIDATION_ERROR', `limit must be one of ${PAGE_SIZES.join(', ')}`);
  }
  const page = whole(query.page, 'page', 1);
  const maxPage = Math.floor(MAX_OFFSET / limit);
  if (page > maxPage) {
    throw httpError(400, 'VALIDATION_ERROR', `page can be at most ${maxPage}`);
  }
  return { page, limit };
}

export function parseSort(sort) {
  const [field, dir] = String(sort || '').split(':');
  if (!Object.hasOwn(SORTABLE, field)) return { departureAt: -1, _id: -1 };
  const order = dir === 'asc' ? 1 : -1;
  return { [SORTABLE[field]]: order, _id: order };
}

export function readReason(body) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 5) {
    throw httpError(400, 'VALIDATION_ERROR', 'A written reason of at least 5 characters is required');
  }
  if (reason.length > 500) {
    throw httpError(400, 'VALIDATION_ERROR', 'The reason can be at most 500 characters');
  }
  return reason;
}

export function buildRideFilter(query, { includeTab = true, anonymised = false } = {}) {
  const parts = [];

  if (query.fromCity) {
    parts.push({ from: { $regex: escapeRegex(String(query.fromCity).trim().slice(0, 80)), $options: 'i' } });
  }
  if (query.toCity) {
    parts.push({ to: { $regex: escapeRegex(String(query.toCity).trim().slice(0, 80)), $options: 'i' } });
  }
  if (['draft', 'published', 'in_progress', 'completed', 'cancelled'].includes(query.status)) {
    parts.push({ status: query.status });
  }
  if (query.bookingMode === 'both') {
    parts.push({ modes: { $all: ['advance', 'instant_join'] } });
  } else if (['advance', 'instant_join', 'entire_ride'].includes(query.bookingMode)) {
    parts.push({ modes: query.bookingMode });
  }
  if (['anyone', 'women_only', 'men_only'].includes(query.preference)) {
    parts.push({ preference: query.preference });
  }
  if (['car', 'van', 'suv'].includes(query.vehicleType)) {
    parts.push({ 'vehicle.type': query.vehicleType });
  }

  const from = parseDate(query.dateFrom, 'dateFrom');
  const to = parseDate(query.dateTo, 'dateTo');
  if (from && to && from > to) {
    throw httpError(400, 'VALIDATION_ERROR', 'dateFrom must be on or before dateTo');
  }
  if (from) parts.push({ departureAt: { $gte: from } });
  if (to) parts.push({ departureAt: { $lte: new Date(to.getTime() + DAY - 1) } });

  for (const [field, minKey, maxKey] of [
    ['pricePerSeat', 'priceMin', 'priceMax'], ['seatsTotal', 'seatsMin', 'seatsMax'],
  ]) {
    const bounds = {};
    for (const [key, operator] of [[minKey, '$gte'], [maxKey, '$lte']]) {
      if (query[key] === undefined || query[key] === '') continue;
      const value = Number(query[key]);
      if (!Number.isFinite(value) || value < 0 || (field === 'seatsTotal' && !Number.isInteger(value))) {
        throw httpError(400, 'VALIDATION_ERROR', `${key} must be a valid non-negative number`);
      }
      bounds[operator] = value;
    }
    if (bounds.$gte > bounds.$lte) throw httpError(400, 'VALIDATION_ERROR', `${minKey} must be on or below ${maxKey}`);
    if (Object.keys(bounds).length) parts.push({ [field]: bounds });
  }

  if (query.hasBookings === 'true') parts.push({ hasBookings: true });
  if (query.hasBookings === 'false') parts.push({ hasBookings: false });
  if (query.isSeries === 'true') parts.push({ isSeries: true });
  if (query.isSeries === 'false') parts.push({ isSeries: false });
  if (query.flagged === 'true') parts.push({ flagged: true });
  if (query.flagged === 'false') parts.push({ flagged: false });

  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const orList = [{ rideCode: rx }, { from: rx }, { to: rx }];
    if (!anonymised) orList.push({ 'driverSnapshot.name': rx });
    parts.push({ $or: orList });
  }

  if (includeTab && query.tab && query.tab !== 'all' && TABS.includes(query.tab)) {
    parts.push({ status: query.tab });
  }

  return parts.length ? { $and: parts } : {};
}

export function toRideListItem(r, anonymised = false) {
  return {
    id: r.rideCode || String(r._id),
    driver: {
      id: r.driverId,
      name: anonymised ? `Driver ${r.driverId}` : r.driverSnapshot?.name || 'Driver',
      rating: r.driverSnapshot?.rating ?? 0,
    },
    from: r.from,
    to: r.to,
    stopCount: r.stopCount ?? 2,
    departureAt: r.departureAt,
    seatsBooked: r.seatsBooked ?? 0,
    seatsTotal: r.seatsTotal,
    pricePerSeat: r.pricePerSeat,
    status: r.status,
    modes: r.modes || ['advance'],
    preference: r.preference || 'anyone',
    vehicleType: r.vehicle?.type || 'car',
    isSeries: Boolean(r.isSeries),
    bookingsCount: r.bookingsCount ?? 0,
    flagged: Boolean(r.flagged),
    createdAt: r.createdAt,
  };
}

function trackingGapSeconds(ride, now) {
  const lastUpdate = new Date(ride.tracking?.lastUpdateAt ?? ride.departureAt ?? now).getTime();
  const currentGap = Number.isFinite(lastUpdate) ? Math.max(0, Math.floor((now - lastUpdate) / 1000)) : 0;
  return Math.max(ride.tracking?.lastGapSeconds ?? 0, currentGap);
}

export function computeIntegrityIssues(ride, segmentSeats, bookings, now = Date.now()) {
  const issues = [];
  if (segmentSeats.some((s) => s.bookedSeats > s.totalSeats)) {
    issues.push({
      code: 'OVERBOOKING',
      severity: 'high',
      message: 'One or more segments have more booked seats than vehicle capacity (NFR-03).',
    });
  }
  if (bookings.some(b => { const expiry = bookingExpiry(b); return b.status === 'requested' && expiry && new Date(expiry).getTime() <= now; })) {
    issues.push({
      code: 'EXPIRED_REQUEST_STALE',
      severity: 'medium',
      message: 'A pending request passed its expiry timestamp without transitioning to Expired (BR-10).',
    });
  }
  const gapSec = trackingGapSeconds(ride, now);
  if (ride.status === 'in_progress' && gapSec > 60) {
    issues.push({
      code: 'TRACKING_GAP',
      severity: 'medium',
      message: `No location update received for ${gapSec} seconds (> 60 s threshold).`,
    });
  }
  return issues;
}

async function findRideByIdOrCode(id) {
  const filter = mongoose.isValidObjectId(id) ? { $or: [{ _id: id }, { rideCode: id }] } : { rideCode: id };
  const ride = await Ride.findOne(filter).lean();
  if (!ride) throw httpError(404, 'NOT_FOUND', 'Ride not found');
  return ride;
}

async function buildRideDetail(ride, anonymised = false, now = Date.now(), canTrack = false) {
  const [stops, segs, bookings] = await Promise.all([
    RideStop.find({ rideId: ride._id }).sort({ order: 1 }).lean(),
    SegmentSeat.find({ rideId: ride._id }).sort({ order: 1 }).lean(),
    Booking.find({ rideId: ride._id }).sort({ requestedAt: -1 }).lean(),
  ]);

  const segmentSeats = segs.map((s) => ({
    segmentId: s.segmentId,
    from: s.from,
    to: s.to,
    totalSeats: s.totalSeats,
    bookedSeats: s.bookedSeats,
    freeSeats: s.totalSeats - s.bookedSeats,
    overbooked: s.bookedSeats > s.totalSeats,
  }));

  const integrityIssues = computeIntegrityIssues(ride, segs, bookings, now);

  const safeBookings = bookings.map((b) => ({
    id: b.bookingCode || String(b._id),
    rideId: ride.rideCode || String(ride._id),
    passenger: { id: b.passengerId, name: anonymised ? `Passenger ${b.passengerId}` : b.passengerName },
    pickup: b.pickup,
    dropoff: b.dropoff,
    seats: b.seats,
    fareTotal: b.fareTotal,
    mode: b.mode,
    status: b.status,
    requestedAt: b.requestedAt,
    expiresAt: bookingExpiry(b),
  }));

  const pins = anonymised
    ? []
    : bookings.flatMap((b) => [
        ...(b.pickupCoords?.lat != null
          ? [{
              id: `${b.bookingCode}-pu`,
              label: `Pickup: ${b.pickup}`,
              sublabel: `${b.passengerName} (${b.seats} seat)`,
              lat: b.pickupCoords.lat,
              lng: b.pickupCoords.lng,
              kind: 'pickup',
            }]
          : []),
        ...(b.dropoffCoords?.lat != null
          ? [{
              id: `${b.bookingCode}-do`,
              label: `Drop-off: ${b.dropoff}`,
              sublabel: b.passengerName,
              lat: b.dropoffCoords.lat,
              lng: b.dropoffCoords.lng,
              kind: 'dropoff',
            }]
          : []),
      ]);

  const roundApprox = (v) => Math.round(v * 100) / 100;
  const exactPos = ride.tracking?.exactPosition;
  const exactAllowed = Boolean(ride.hasSos);

  return {
    id: ride.rideCode || String(ride._id),
    driver: {
      id: ride.driverId,
      name: anonymised ? `Driver ${ride.driverId}` : ride.driverSnapshot?.name || 'Driver',
      rating: ride.driverSnapshot?.rating ?? 0,
      reliability: ride.driverSnapshot?.reliability ?? 0,
    },
    vehicle: ride.vehicle,
    from: ride.from,
    to: ride.to,
    stopCount: stops.length || ride.stopCount,
    stops: stops.map((s) => ({
      id: String(s._id),
      order: s.order,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      durationMin: s.durationMin,
      eta: s.eta,
      type: s.type,
    })),
    segmentSeats,
    departureAt: ride.departureAt,
    estimatedArrivalAt: ride.estimatedArrivalAt,
    distanceKm: ride.distanceKm,
    durationMin: ride.durationMin,
    seatsBooked: ride.seatsBooked,
    seatsTotal: ride.seatsTotal,
    pricePerSeat: ride.pricePerSeat,
    recommendedRange: ride.recommendedRange,
    sampleFares: ride.sampleFares || [],
    status: ride.status,
    modes: ride.modes || ['advance'],
    preference: ride.preference || 'anyone',
    entireRideAllowed: Boolean(ride.entireRideAllowed),
    isSeries: Boolean(ride.isSeries),
    seriesId: ride.seriesId,
    seriesLabel: ride.seriesLabel,
    bookingsCount: ride.bookingsCount ?? safeBookings.length,
    flagged: Boolean(ride.flagged),
    flagReason: ride.flagReason,
    cancellationReason: ride.cancellationReason,
    createdAt: ride.createdAt,
    bookings: safeBookings,
    pins,
    liveMarker:
      ride.status === 'in_progress' && canTrack && !anonymised && exactPos?.lat != null && exactPos?.lng != null
        ? {
            id: ride.rideCode || String(ride._id),
            label: `${ride.rideCode} · ${ride.from} → ${ride.to}`,
            badge: ride.hasSos ? 'SOS' : `${ride.seatsBooked}/${ride.seatsTotal}`,
            lat: exactAllowed ? exactPos.lat : roundApprox(exactPos.lat),
            lng: exactAllowed ? exactPos.lng : roundApprox(exactPos.lng),
            status: ride.hasSos ? 'sos' : ride.delayed ? 'delayed' : 'normal',
            approximate: !exactAllowed,
          }
        : null,
    tracking: {
      updatesCount: ride.tracking?.updatesCount ?? 0,
      lastUpdateAt: ride.tracking?.lastUpdateAt ?? null,
      gapOver60s: ride.status === 'in_progress' && trackingGapSeconds(ride, now) > 60,
      lastGapSeconds: trackingGapSeconds(ride, now),
    },
    integrityIssues,
    linkedRatings: ride.linkedRatings || [],
    linkedReports: ride.linkedReports || [],
    linkedNotifications: ride.linkedNotifications || [],
    timeline: ride.timeline || [],
  };
}

// GET /admin/rides (P10)
router.get('/', requirePermission('rides_bookings', 'view'), async (req, res, next) => {
  try {
    const anonymised = req.access.scope === 'anonymised';
    const { page, limit } = parsePaging(req.query);
    const filter = buildRideFilter(req.query, { includeTab: true, anonymised });
    const base = buildRideFilter(req.query, { includeTab: false, anonymised });

    const countFor = (tab) => {
      if (tab === 'all') return Ride.countDocuments(base);
      const parts = [base, { status: tab }].filter((p) => Object.keys(p).length);
      return Ride.countDocuments(parts.length ? { $and: parts } : {});
    };

    const [rows, total, ...tabCounts] = await Promise.all([
      Ride.find(filter)
        .sort(parseSort(req.query.sort))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Ride.countDocuments(filter),
      ...TABS.map(countFor),
    ]);

    res.json({
      data: rows.map((r) => toRideListItem(r, anonymised)),
      meta: {
        page,
        limit,
        total,
        updatedAt: new Date().toISOString(),
        counts: Object.fromEntries(TABS.map((t, i) => [t, tabCounts[i]])),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /admin/rides/summary (P03 Dashboard)
router.get('/summary', requirePermission('rides_bookings', 'view'), async (req, res, next) => {
  try {
    const now = new Date();
    const colomboNow = new Date(now.getTime() + COLOMBO_OFFSET);
    const startOfToday = new Date(
      Date.UTC(colomboNow.getUTCFullYear(), colomboNow.getUTCMonth(), colomboNow.getUTCDate()) - COLOMBO_OFFSET
    );

    const [inProgress, publishedToday, totalBookings, acceptedBookings, totalRides, cancelledRides] = await Promise.all([
      Ride.countDocuments({ status: 'in_progress' }),
      Ride.countDocuments({ status: { $in: ['published', 'in_progress', 'completed', 'cancelled'] }, createdAt: { $gte: startOfToday, $lte: now } }),
      Booking.countDocuments({}),
      Booking.countDocuments({ status: { $in: ['accepted', 'picked_up', 'completed'] } }),
      Ride.countDocuments({}),
      Ride.countDocuments({ status: 'cancelled' }),
    ]);

    res.json({
      data: {
        inProgress,
        publishedToday,
        acceptanceRate: totalBookings > 0 ? Number(((acceptedBookings / totalBookings) * 100).toFixed(1)) : 0,
        cancellationRate: totalRides > 0 ? Number(((cancelledRides / totalRides) * 100).toFixed(1)) : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /admin/rides/:id (P11)
router.get('/:id', requirePermission('rides_bookings', 'view'), async (req, res, next) => {
  try {
    const ride = await findRideByIdOrCode(req.params.id);
    const detail = await buildRideDetail(ride, req.access.scope === 'anonymised', Date.now(), can(req.user.role, 'live_map', 'full'));
    res.json({ data: detail });
  } catch (err) {
    next(err);
  }
});

// POST /admin/rides/:id/cancel (P10, P11)
router.post('/:id/cancel', requirePermission('rides_bookings', 'full'), async (req, res, next) => {
  try {
    const reason = readReason(req.body);
    const before = await findRideByIdOrCode(req.params.id);

    if (before.status !== 'published' && before.status !== 'in_progress') {
      throw httpError(409, 'CONFLICT', 'Only Published or In Progress rides can be cancelled.');
    }

    const after = await cancellationTransaction(async (session) => {
      const now = new Date();
      const updated = await Ride.findOneAndUpdate(
        { _id: before._id, status: before.status },
        {
          $set: { status: 'cancelled', cancellationReason: reason },
          $inc: { version: 1 },
          $push: { timeline: { id: `tl-${now.getTime()}`, title: 'Ride cancelled by admin', by: req.user.name, at: now, note: reason } },
        }, { session, returnDocument: 'after', lean: true },
      );
      if (!updated) throw httpError(409, 'CONFLICT', 'Ride status changed before cancellation could complete.');
      const active = await Booking.find({ rideId: before._id, status: { $in: ['requested', 'accepted', 'picked_up'] } }).session(session).lean();
      for (const booking of active) {
        await cancelBooking(booking, `Ride cancelled by admin: ${reason}`, req, session, now);
      }
      await auditCancellation(req, session, {
        action: 'ride.cancel', targetType: 'ride', targetId: updated.rideCode || String(updated._id),
        reason, before: { status: before.status }, after: { status: 'cancelled' },
      });
      if (active.some(b => ['accepted', 'picked_up'].includes(b.status))) {
        return Ride.findById(updated._id).session(session).lean();
      }
      return updated;
    });

    const detail = await buildRideDetail(after, false);
    res.json({ data: detail });
  } catch (err) {
    next(err);
  }
});

// POST /admin/rides/:id/flag (P10, P11)
router.post('/:id/flag', requirePermission('rides_bookings', 'full'), async (req, res, next) => {
  try {
    const reason = readReason(req.body);
    const before = await findRideByIdOrCode(req.params.id);
    const now = new Date();

    const after = await Ride.findOneAndUpdate(
      { _id: before._id },
      {
        $set: { flagged: true, flagReason: reason },
        $inc: { version: 1 },
        $push: {
          timeline: {
            id: `tl-flag-${Date.now()}`,
            title: 'Flagged for review',
            by: req.user.name,
            at: now,
            note: reason,
          },
        },
      },
      { returnDocument: 'after', lean: true }
    );

    await auditLog({
      req,
      action: 'ride.flag',
      targetType: 'ride',
      targetId: after.rideCode || String(after._id),
      reason,
      before: { flagged: Boolean(before.flagged) },
      after: { flagged: true },
    });

    res.json({ data: { ok: true, message: 'Ride flagged for review' } });
  } catch (err) {
    next(err);
  }
});

export default router;
