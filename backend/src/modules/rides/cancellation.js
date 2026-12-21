import mongoose from 'mongoose';
import { Booking, Ride, SegmentSeat } from './rides.model.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';

export function cancellationTransaction(work) {
  return mongoose.connection.transaction(work);
}

export function cancellationNotices(booking, now) {
  return [...new Set([booking.passengerId, booking.driverId].filter(Boolean))].map(recipientId => ({
    id: `${booking.bookingCode || booking._id}:cancel:${recipientId}`,
    recipientId, event: 'booking.cancelled', channel: 'in_app', status: 'queued', at: now,
  }));
}

export async function releaseBookingSeats(booking, session) {
  if (!['accepted', 'picked_up'].includes(booking.status)) return;
  const segments = await SegmentSeat.find({ rideId: booking.rideId }).session(session).lean();
  const occupied = segments.filter(segment => booking.mode === 'entire_ride' ||
    (booking.segments || []).some(value => value === segment.segmentId || value === `${segment.from} → ${segment.to}`));
  if (!occupied.length) throw httpError(409, 'CONFLICT', 'Booking segments could not be identified.');
  const release = await SegmentSeat.updateMany(
    { _id: { $in: occupied.map(segment => segment._id) }, bookedSeats: { $gte: booking.seats } },
    { $inc: { bookedSeats: -booking.seats, freeSeats: booking.seats } }, { session },
  );
  if (release.modifiedCount !== occupied.length) throw httpError(409, 'CONFLICT', 'Segment seat counts changed.');
  const releasedIds = new Set(occupied.map(segment => String(segment._id)));
  const seatsBooked = Math.max(0, ...segments.map(segment => segment.bookedSeats - (releasedIds.has(String(segment._id)) ? booking.seats : 0)));
  const ride = await Ride.updateOne({ _id: booking.rideId },
    { $set: { seatsBooked }, $inc: { version: 1 } }, { session });
  if ((ride.matchedCount ?? ride.modifiedCount) !== 1) throw httpError(409, 'CONFLICT', 'Ride seat counts changed.');
}

export async function cancelBooking(booking, reason, req, session, now) {
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: booking.status, ...(booking.version != null ? { version: booking.version } : {}) },
    {
      $set: { status: 'cancelled', cancelledBy: 'admin', cancellationReason: reason },
      $inc: { version: 1 },
      $push: {
        timeline: { id: `cancel-${booking._id}-${now.getTime()}`, title: 'Booking cancelled by admin', by: req.user.name, at: now, note: reason },
        notificationsSent: { $each: cancellationNotices(booking, now) },
      },
    }, { session, returnDocument: 'after', lean: true },
  );
  if (!updated) throw httpError(409, 'CONFLICT', 'Booking changed state before cancellation could complete.');
  await releaseBookingSeats(booking, session);
  return updated;
}

export async function auditCancellation(req, session, details) {
  await auditLog({ req, session, strict: true, ...details });
}
