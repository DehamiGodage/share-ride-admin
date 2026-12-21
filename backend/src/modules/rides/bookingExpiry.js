const INSTANT_JOIN_MS = 120000;

// Older records may have no expiry, or a longer expiry than Instant Join permits.
export function bookingExpiry(booking) {
  if (booking.mode !== 'instant_join' || !booking.requestedAt) return booking.expiresAt ?? null;
  const deadline = new Date(booking.requestedAt).getTime() + INSTANT_JOIN_MS;
  const stored = booking.expiresAt ? new Date(booking.expiresAt).getTime() : Infinity;
  return new Date(Math.min(deadline, stored));
}

export function expiringBookingFilter(now, minutes) {
  const until = new Date(now.getTime() + minutes * 60000);
  const instantDeadline = { $add: ['$requestedAt', INSTANT_JOIN_MS] };
  const effectiveDeadline = { $min: [{ $ifNull: ['$expiresAt', instantDeadline] }, instantDeadline] };
  return {
    status: 'requested',
    $or: [
      { mode: { $ne: 'instant_join' }, expiresAt: { $gt: now, $lte: until } },
      { mode: 'instant_join', $expr: { $and: [{ $gt: [effectiveDeadline, now] }, { $lte: [effectiveDeadline, until] }] } },
    ],
  };
}
