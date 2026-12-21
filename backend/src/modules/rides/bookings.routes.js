import express from 'express';
import mongoose from 'mongoose';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { Booking, Ride, SegmentSeat } from './rides.model.js';
import { parseDate, parsePaging, readReason } from './rides.routes.js';

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const TABS = ['all', 'requested', 'accepted', 'picked_up', 'completed', 'cancelled', 'expired', 'no_show'];
const SORTABLE = {
  id: 'bookingCode',
  rideId: 'rideCode',
  seats: 'seats',
  fareTotal: 'fareTotal',
  status: 'status',
  requestedAt: 'requestedAt',
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildBookingFilter(query, { includeTab = true, anonymised = false } = {}) {
  const parts = [];

  if (['advance', 'instant_join', 'entire_ride'].includes(query.mode)) {
    parts.push({ mode: query.mode });
  }
  if (query.route) {
    parts.push({ route: { $regex: escapeRegex(String(query.route).trim().slice(0, 80)), $options: 'i' } });
  }
  if (query.driver && !anonymised) {
    parts.push({ driverName: { $regex: escapeRegex(String(query.driver).trim().slice(0, 80)), $options: 'i' } });
  }
  if (query.passenger && !anonymised) {
    parts.push({ passengerName: { $regex: escapeRegex(String(query.passenger).trim().slice(0, 80)), $options: 'i' } });
  }
  if (['passenger', 'driver', 'system', 'admin'].includes(query.cancelledBy)) {
    parts.push({ cancelledBy: query.cancelledBy });
  }
  if (['requested', 'accepted', 'picked_up', 'completed', 'cancelled', 'expired', 'no_show'].includes(query.status)) {
    parts.push({ status: query.status });
  }

  const from = parseDate(query.dateFrom, 'dateFrom');
  const to = parseDate(query.dateTo, 'dateTo');
  if (from && to && from > to) {
    throw httpError(400, 'VALIDATION_ERROR', 'dateFrom must be on or before dateTo');
  }
  if (from) parts.push({ requestedAt: { $gte: from } });
  if (to) parts.push({ requestedAt: { $lte: new Date(to.getTime() + DAY - 1) } });

  for (const [field, minKey, maxKey] of [
    ['seats', 'seatsMin', 'seatsMax'], ['fareTotal', 'fareMin', 'fareMax'],
  ]) {
    const bounds = {};
    for (const [key, operator] of [[minKey, '$gte'], [maxKey, '$lte']]) {
      if (query[key] === undefined || query[key] === '') continue;
      const value = Number(query[key]);
      if (!Number.isFinite(value) || value < 0 || (field === 'seats' && !Number.isInteger(value))) {
        throw httpError(400, 'VALIDATION_ERROR', `${key} must be a valid non-negative number`);
      }
      bounds[operator] = value;
    }
    if (bounds.$gte > bounds.$lte) throw httpError(400, 'VALIDATION_ERROR', `${minKey} must be on or below ${maxKey}`);
    if (Object.keys(bounds).length) parts.push({ [field]: bounds });
  }

  if (query.expiringWithinMinutes !== undefined && query.expiringWithinMinutes !== '') {
    const mins = Number(query.expiringWithinMinutes);
    if (!Number.isFinite(mins) || mins < 1) {
      throw httpError(400, 'VALIDATION_ERROR', 'expiringWithinMinutes must be a positive number');
    }
    const now = new Date();
    parts.push({
      status: 'requested',
      expiresAt: { $gt: now, $lte: new Date(now.getTime() + mins * 60 * 1000) },
    });
  }

  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const orList = [{ bookingCode: rx }, { rideCode: rx }, { route: rx }, { pickup: rx }, { dropoff: rx }];
    if (!anonymised) {
      orList.push({ passengerName: rx }, { driverName: rx });
    }
    parts.push({ $or: orList });
  }

  if (includeTab && query.tab && query.tab !== 'all' && TABS.includes(query.tab)) {
    parts.push({ status: query.tab });
  }

  return parts.length ? { $and: parts } : {};
}

function parseBookingSort(sort) {
  const [field, dir] = String(sort || '').split(':');
  if (!Object.hasOwn(SORTABLE, field)) return { requestedAt: -1, _id: -1 };
  const order = dir === 'asc' ? 1 : -1;
  return { [SORTABLE[field]]: order, _id: order };
}

export function toBookingListItem(b, anonymised = false) {
  return {
    id: b.bookingCode || String(b._id),
    rideId: b.rideCode || String(b.rideId),
    route: b.route,
    passenger: {
      id: b.passengerId,
      name: anonymised ? `Passenger ${b.passengerId}` : b.passengerName,
    },
    driver: {
      id: b.driverId,
      name: anonymised ? `Driver ${b.driverId}` : b.driverName,
    },
    pickup: b.pickup,
    dropoff: b.dropoff,
    seats: b.seats,
    farePerSeat: b.farePerSeat,
    fareTotal: b.fareTotal,
    mode: b.mode,
    status: b.status,
    requestedAt: b.requestedAt,
    expiresAt: b.expiresAt,
    driverResponseSeconds: b.driverResponseSeconds,
    cancelledBy: b.cancelledBy,
  };
}

function toBookingDetail(b, anonymised = false) {
  return {
    ...toBookingListItem(b, anonymised),
    segments: b.segments || [],
    fareCalculation: b.fareCalculation || {
      pricePerSeat: b.farePerSeat,
      passengerDistanceKm: 0,
      totalDistanceKm: 0,
      roundedFarePerSeat: b.farePerSeat,
    },
    cancellationReason: b.cancellationReason,
    pinConfirmed: Boolean(b.pinConfirmed),
    timeline: b.timeline || [],
    notificationsSent: b.notificationsSent || [],
  };
}

async function findBookingByIdOrCode(id) {
  const filter = mongoose.isValidObjectId(id) ? { $or: [{ _id: id }, { bookingCode: id }] } : { bookingCode: id };
  const b = await Booking.findOne(filter).lean();
  if (!b) throw httpError(404, 'NOT_FOUND', 'Booking not found');
  return b;
}

// GET /admin/bookings (P12)
router.get('/', requirePermission('rides_bookings', 'view'), async (req, res, next) => {
  try {
    const anonymised = req.access.scope === 'anonymised';
    const { page, limit } = parsePaging(req.query);
    const filter = buildBookingFilter(req.query, { includeTab: true, anonymised });
    const base = buildBookingFilter(req.query, { includeTab: false, anonymised });

    const countFor = (tab) => {
      if (tab === 'all') return Booking.countDocuments(base);
      const parts = [base, { status: tab }].filter((p) => Object.keys(p).length);
      return Booking.countDocuments(parts.length ? { $and: parts } : {});
    };

    const [rows, total, ...tabCounts] = await Promise.all([
      Booking.find(filter)
        .sort(parseBookingSort(req.query.sort))
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Booking.countDocuments(filter),
      ...TABS.map(countFor),
    ]);

    res.json({
      data: rows.map((b) => toBookingListItem(b, anonymised)),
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

// GET /admin/bookings/:id (P12 drawer)
router.get('/:id', requirePermission('rides_bookings', 'view'), async (req, res, next) => {
  try {
    const booking = await findBookingByIdOrCode(req.params.id);
    res.json({ data: toBookingDetail(booking, req.access.scope === 'anonymised') });
  } catch (err) {
    next(err);
  }
});

// POST /admin/bookings/:id/force-cancel (P12)
router.post('/:id/force-cancel', requirePermission('rides_bookings', 'full'), async (req, res, next) => {
  try {
    const reason = readReason(req.body);
    const before = await findBookingByIdOrCode(req.params.id);

    if (['completed', 'cancelled', 'expired', 'no_show'].includes(before.status)) {
      throw httpError(409, 'CONFLICT', `Booking is already ${before.status} and cannot be force-cancelled.`);
    }

    const now = new Date();
    const after = await Booking.findOneAndUpdate(
      { _id: before._id, status: { $in: ['requested', 'accepted', 'picked_up'] } },
      {
        $set: {
          status: 'cancelled',
          cancelledBy: 'admin',
          cancellationReason: reason,
        },
        $inc: { version: 1 },
        $push: {
          timeline: {
            id: `tl-fc-${Date.now()}`,
            title: 'Force cancelled by admin',
            by: req.user.name,
            at: now,
            note: reason,
          },
        },
      },
      { returnDocument: 'after', lean: true }
    );
    if (!after) {
      throw httpError(409, 'CONFLICT', 'Booking changed state before force cancel could complete.');
    }

    // Release seats on ride and segments if previously counted as accepted/picked_up
    if (before.status === 'accepted' || before.status === 'picked_up') {
      await Promise.all([
        Ride.updateOne(
          { _id: before.rideId, seatsBooked: { $gte: before.seats } },
          { $inc: { seatsBooked: -before.seats } }
        ),
        SegmentSeat.updateMany(
          { rideId: before.rideId, bookedSeats: { $gte: before.seats } },
          { $inc: { bookedSeats: -before.seats, freeSeats: before.seats } }
        ),
      ]);
    }

    await auditLog({
      req,
      action: 'booking.force_cancel',
      targetType: 'booking',
      targetId: after.bookingCode || String(after._id),
      reason,
      before: { status: before.status },
      after: { status: 'cancelled', cancelledBy: 'admin' },
    });

    res.json({ data: toBookingDetail(after, false) });
  } catch (err) {
    next(err);
  }
});

export default router;
