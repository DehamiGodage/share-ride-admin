import { http, HttpResponse } from 'msw';
import { API } from './api.js';
import { MOCK_BOOKINGS, MOCK_BREAK_GLASS, MOCK_RIDES } from './rides.data.js';

const fail = (status, code, message) =>
  HttpResponse.json({ error: { code, message } }, { status });

const colomboDay = (iso) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });

const isAnalyst = (request) => request.headers.get('x-dev-role') === 'analyst';

function toRideListItem(r, analyst = false) {
  return {
    id: r.id,
    driver: analyst
      ? { id: r.driver.id, name: `Driver ${r.driver.id}`, rating: r.driver.rating }
      : { id: r.driver.id, name: r.driver.name, rating: r.driver.rating },
    from: r.from,
    to: r.to,
    stopCount: r.stopCount,
    departureAt: r.departureAt,
    seatsBooked: r.seatsBooked,
    seatsTotal: r.seatsTotal,
    pricePerSeat: r.pricePerSeat,
    status: r.status,
    modes: r.modes,
    preference: r.preference,
    vehicleType: r.vehicle.type,
    isSeries: r.isSeries,
    bookingsCount: r.bookingsCount,
    flagged: r.flagged,
    createdAt: r.createdAt,
  };
}

function toRideDetail(r, analyst = false, canTrack = false) {
  const rideBookings = MOCK_BOOKINGS.filter((b) => b.rideId === r.id).map((b) => ({
    ...b,
    passenger: analyst ? { id: b.passenger.id, name: `Passenger ${b.passenger.id}` } : b.passenger,
    driver: analyst ? { id: b.driver.id, name: `Driver ${b.driver.id}` } : b.driver,
  }));

  const exactAllowed = r.tracking.hasSos;

  return {
    ...r,
    tracking: { updatesCount: r.tracking.updatesCount, lastUpdateAt: r.tracking.lastUpdateAt, lastGapSeconds: r.tracking.lastGapSeconds, gapOver60s: r.tracking.lastGapSeconds > 60 },
    driver: analyst ? { ...r.driver, name: `Driver ${r.driver.id}` } : r.driver,
    bookings: rideBookings,
    pins: !analyst
      ? rideBookings.flatMap((b) => [
          { id: `${b.id}-pu`, label: `Pickup: ${b.pickup}`, sublabel: analyst ? b.id : `${b.passenger.name} (${b.seats} seat)`, lat: b.pickupCoords.lat, lng: b.pickupCoords.lng, kind: 'pickup' },
          { id: `${b.id}-do`, label: `Drop-off: ${b.dropoff}`, sublabel: analyst ? b.id : b.passenger.name, lat: b.dropoffCoords.lat, lng: b.dropoffCoords.lng, kind: 'dropoff' },
        ])
      : [],
    liveMarker:
      r.status === 'in_progress' && canTrack && !analyst
        ? {
            id: r.id,
            label: `${r.id} · ${r.from} → ${r.to}`,
            badge: r.tracking.hasSos ? 'SOS' : `${r.seatsBooked}/${r.seatsTotal}`,
            lat: exactAllowed ? r.tracking.exactPosition.lat : r.tracking.approxPosition.lat,
            lng: exactAllowed ? r.tracking.exactPosition.lng : r.tracking.approxPosition.lng,
            status: r.tracking.hasSos ? 'sos' : r.tracking.delayed ? 'delayed' : 'normal',
            approximate: !exactAllowed,
          }
        : null,
  };
}

function toBookingListItem(b, analyst = false) {
  return {
    id: b.id,
    rideId: b.rideId,
    route: b.route,
    passenger: analyst ? { id: b.passenger.id, name: `Passenger ${b.passenger.id}` } : b.passenger,
    driver: analyst ? { id: b.driver.id, name: `Driver ${b.driver.id}` } : b.driver,
    pickup: b.pickup,
    dropoff: b.dropoff,
    seats: b.seats,
    fareTotal: b.fareTotal,
    farePerSeat: b.farePerSeat,
    mode: b.mode,
    status: b.status,
    requestedAt: b.requestedAt,
    expiresAt: b.expiresAt,
    driverResponseSeconds: b.driverResponseSeconds,
    cancelledBy: b.cancelledBy,
  };
}

function cancelMockBooking(booking, reason, now) {
  const ride = MOCK_RIDES.find(r => r.id === booking.rideId);
  if (ride && ['accepted', 'picked_up'].includes(booking.status)) {
    for (const segment of ride.segmentSeats) {
      if (booking.mode === 'entire_ride' || booking.segments.includes(segment.segmentId) || booking.segments.includes(`${segment.from} → ${segment.to}`)) {
        segment.bookedSeats = Math.max(0, segment.bookedSeats - booking.seats);
        segment.freeSeats = segment.totalSeats - segment.bookedSeats;
        segment.overbooked = segment.bookedSeats > segment.totalSeats;
      }
    }
    ride.seatsBooked = Math.max(0, ...ride.segmentSeats.map(segment => segment.bookedSeats));
  }
  booking.status = 'cancelled';
  booking.cancelledBy = 'admin';
  booking.cancellationReason = reason;
  booking.timeline.push({ id: `${booking.id}-cancel-${Date.now()}`, title: 'Booking cancelled by admin', by: 'Dev Admin', at: now, note: reason });
  booking.notificationsSent = [...(booking.notificationsSent || []), ...[booking.passenger.id, booking.driver.id].map(id => ({ id: `${booking.id}-cancel-${id}`, event: 'booking.cancelled', channel: 'in_app', status: 'queued', at: now }))];
}

const canManageRides = request => ['super_admin', 'operations'].includes(request.headers.get('x-dev-role') || 'super_admin');

const RIDE_TABS = ['published', 'in_progress', 'completed', 'cancelled', 'draft', 'all'];
const BOOKING_TABS = ['all', 'requested', 'accepted', 'picked_up', 'completed', 'cancelled', 'expired', 'no_show'];

export const ridesHandlers = [
  // GET /admin/rides (P10)
  http.get(`${API}/admin/rides`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const analyst = isAnalyst(request);
    const tab = p.get('tab') || 'all';
    const page = Number(p.get('page') || 1);
    const limit = Number(p.get('limit') || 25);
    const [sortKey, sortDir] = (p.get('sort') || 'departureAt:desc').split(':');
    const q = (p.get('q') || '').trim().toLowerCase();

    const base = MOCK_RIDES.filter((r) => {
      if (q) {
        const hay = `${r.id} ${analyst ? '' : r.driver.name} ${r.from} ${r.to}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (p.get('fromCity') && !r.from.toLowerCase().includes(p.get('fromCity').toLowerCase())) return false;
      if (p.get('toCity') && !r.to.toLowerCase().includes(p.get('toCity').toLowerCase())) return false;
      if (p.get('status') && r.status !== p.get('status')) return false;
      if (p.get('bookingMode')) {
        const bm = p.get('bookingMode');
        if (bm === 'both' && !(r.modes.includes('advance') && r.modes.includes('instant_join'))) return false;
        if (bm !== 'both' && !r.modes.includes(bm)) return false;
      }
      if (p.get('preference') && r.preference !== p.get('preference')) return false;
      if (p.get('vehicleType') && r.vehicle.type !== p.get('vehicleType')) return false;
      if (p.get('dateFrom') && colomboDay(r.departureAt) < p.get('dateFrom')) return false;
      if (p.get('dateTo') && colomboDay(r.departureAt) > p.get('dateTo')) return false;
      if (p.get('priceMin') && r.pricePerSeat < Number(p.get('priceMin'))) return false;
      if (p.get('priceMax') && r.pricePerSeat > Number(p.get('priceMax'))) return false;
      if (p.get('seatsMin') && r.seatsTotal < Number(p.get('seatsMin'))) return false;
      if (p.get('seatsMax') && r.seatsTotal > Number(p.get('seatsMax'))) return false;
      if (p.get('hasBookings') === 'true' && !r.hasBookings) return false;
      if (p.get('hasBookings') === 'false' && r.hasBookings) return false;
      if (p.get('isSeries') === 'true' && !r.isSeries) return false;
      if (p.get('isSeries') === 'false' && r.isSeries) return false;
      if (p.get('flagged') === 'true' && !r.flagged) return false;
      if (p.get('flagged') === 'false' && r.flagged) return false;
      return true;
    });

    const filtered = base
      .filter((r) => (tab === 'all' ? true : r.status === tab))
      .sort((a, b) => {
        let av = a[sortKey];
        let bv = b[sortKey];
        if (sortKey === 'driver') {
          av = a.driver.name;
          bv = b.driver.name;
        }
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });

    return HttpResponse.json({
      data: filtered.slice((page - 1) * limit, page * limit).map((r) => toRideListItem(r, analyst)),
      meta: {
        page,
        limit,
        total: filtered.length,
        updatedAt: new Date().toISOString(),
        counts: Object.fromEntries(
          RIDE_TABS.map((t) => [t, t === 'all' ? base.length : base.filter((r) => r.status === t).length])
        ),
      },
    });
  }),

  // GET /admin/rides/summary (P03 Dashboard feed)
  http.get(`${API}/admin/rides/summary`, () => {
    const inProgress = MOCK_RIDES.filter((r) => r.status === 'in_progress').length;
    const today = colomboDay(new Date().toISOString());
    const publishedToday = MOCK_RIDES.filter((r) => r.status === 'published' && colomboDay(r.createdAt) === today).length;
    return HttpResponse.json({
      data: {
        inProgress,
        publishedToday,
        acceptanceRate: 84.5,
        cancellationRate: 6.8,
      },
    });
  }),

  // GET /admin/rides/:id (P11)
  http.get(`${API}/admin/rides/:id`, ({ params, request }) => {
    const ride = MOCK_RIDES.find((r) => r.id === params.id);
    if (!ride) return fail(404, 'NOT_FOUND', 'Ride not found');
    return HttpResponse.json({ data: toRideDetail(ride, isAnalyst(request), ['super_admin', 'safety'].includes(request.headers.get('x-dev-role') || 'super_admin')) });
  }),

  // POST /admin/rides/:id/cancel (P10, P11)
  http.post(`${API}/admin/rides/:id/cancel`, async ({ params, request }) => {
    if (!canManageRides(request)) return fail(403, 'FORBIDDEN', 'Access denied');
    const ride = MOCK_RIDES.find((r) => r.id === params.id);
    if (!ride) return fail(404, 'NOT_FOUND', 'Ride not found');
    if (ride.status !== 'published' && ride.status !== 'in_progress') {
      return fail(409, 'CONFLICT', 'Only Published or In Progress rides can be cancelled by an admin.');
    }
    const body = await request.json();
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) return fail(400, 'VALIDATION_ERROR', 'A written reason of at least 5 characters is required.');

    ride.status = 'cancelled';
    ride.cancellationReason = reason;
    const nowIso = new Date().toISOString();
    ride.timeline.push({
      id: `${ride.id}-tl-cancel-${Date.now()}`,
      title: 'Ride cancelled by admin',
      by: 'Dev Admin',
      at: nowIso,
      note: reason,
    });
    MOCK_BOOKINGS.forEach(b => {
      if (b.rideId === ride.id && ['requested', 'accepted', 'picked_up'].includes(b.status)) {
        cancelMockBooking(b, `Ride cancelled by admin: ${reason}`, nowIso);
      }
    });

    return HttpResponse.json({ data: toRideDetail(ride, isAnalyst(request), ['super_admin', 'safety'].includes(request.headers.get('x-dev-role') || 'super_admin')) });
  }),

  // POST /admin/rides/:id/flag (P10, P11)
  http.post(`${API}/admin/rides/:id/flag`, async ({ params, request }) => {
    if (!canManageRides(request)) return fail(403, 'FORBIDDEN', 'Access denied');
    const ride = MOCK_RIDES.find((r) => r.id === params.id);
    if (!ride) return fail(404, 'NOT_FOUND', 'Ride not found');
    const body = await request.json();
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) return fail(400, 'VALIDATION_ERROR', 'A written reason of at least 5 characters is required.');

    ride.flagged = true;
    ride.flagReason = reason;
    ride.timeline.push({
      id: `${ride.id}-tl-flag-${Date.now()}`,
      title: 'Flagged for review',
      by: 'Dev Admin',
      at: new Date().toISOString(),
      note: reason,
    });
    return HttpResponse.json({ data: { ok: true, message: 'Ride flagged for review' } });
  }),

  // GET /admin/bookings (P12)
  http.get(`${API}/admin/bookings`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const analyst = isAnalyst(request);
    const tab = p.get('tab') || p.get('status') || 'all';
    const page = Number(p.get('page') || 1);
    const limit = Number(p.get('limit') || 25);
    const [sortKey, sortDir] = (p.get('sort') || 'requestedAt:desc').split(':');
    const q = (p.get('q') || '').trim().toLowerCase();

    const base = MOCK_BOOKINGS.filter((b) => {
      if (q) {
        const hay = `${b.id} ${b.rideId} ${b.route} ${b.pickup} ${b.dropoff} ${analyst ? '' : `${b.passenger.name} ${b.driver.name}`}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (p.get('mode') && b.mode !== p.get('mode')) return false;
      if (p.get('route') && !b.route.toLowerCase().includes(p.get('route').toLowerCase())) return false;
      if (p.get('driver') && !analyst && !b.driver.name.toLowerCase().includes(p.get('driver').toLowerCase())) return false;
      if (p.get('passenger') && !analyst && !b.passenger.name.toLowerCase().includes(p.get('passenger').toLowerCase())) return false;
      if (p.get('cancelledBy') && b.cancelledBy !== p.get('cancelledBy')) return false;
      if (p.get('dateFrom') && colomboDay(b.requestedAt) < p.get('dateFrom')) return false;
      if (p.get('dateTo') && colomboDay(b.requestedAt) > p.get('dateTo')) return false;
      if (p.get('seatsMin') && b.seats < Number(p.get('seatsMin'))) return false;
      if (p.get('seatsMax') && b.seats > Number(p.get('seatsMax'))) return false;
      if (p.get('fareMin') && b.fareTotal < Number(p.get('fareMin'))) return false;
      if (p.get('fareMax') && b.fareTotal > Number(p.get('fareMax'))) return false;
      if (p.get('expiringWithinMinutes')) {
        const mins = Number(p.get('expiringWithinMinutes'));
        if (!b.expiresAt || b.status !== 'requested') return false;
        const diffMin = (Date.parse(b.expiresAt) - Date.now()) / 60000;
        if (diffMin <= 0 || diffMin > mins) return false;
      }
      return true;
    });

    const filtered = base
      .filter((b) => (tab === 'all' ? true : b.status === tab))
      .sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        const cmp =
          typeof av === 'number' && typeof bv === 'number'
            ? av - bv
            : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });

    return HttpResponse.json({
      data: filtered.slice((page - 1) * limit, page * limit).map((b) => toBookingListItem(b, analyst)),
      meta: {
        page,
        limit,
        total: filtered.length,
        updatedAt: new Date().toISOString(),
        counts: Object.fromEntries(
          BOOKING_TABS.map((t) => [t, t === 'all' ? base.length : base.filter((b) => b.status === t).length])
        ),
      },
    });
  }),

  // GET /admin/bookings/:id (P12 drawer)
  http.get(`${API}/admin/bookings/:id`, ({ params, request }) => {
    const b = MOCK_BOOKINGS.find((item) => item.id === params.id);
    if (!b) return fail(404, 'NOT_FOUND', 'Booking not found');
    const analyst = isAnalyst(request);
    return HttpResponse.json({
      data: {
        ...b,
        passenger: analyst ? { id: b.passenger.id, name: `Passenger ${b.passenger.id}` } : b.passenger,
        driver: analyst ? { id: b.driver.id, name: `Driver ${b.driver.id}` } : b.driver,
      },
    });
  }),

  // POST /admin/bookings/:id/force-cancel (P12)
  http.post(`${API}/admin/bookings/:id/force-cancel`, async ({ params, request }) => {
    if (!canManageRides(request)) return fail(403, 'FORBIDDEN', 'Access denied');
    const b = MOCK_BOOKINGS.find((item) => item.id === params.id);
    if (!b) return fail(404, 'NOT_FOUND', 'Booking not found');
    if (['completed', 'cancelled', 'expired', 'no_show'].includes(b.status)) {
      return fail(409, 'CONFLICT', `Booking is already ${b.status} and cannot be force-cancelled.`);
    }
    const body = await request.json();
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) return fail(400, 'VALIDATION_ERROR', 'A written reason of at least 5 characters is required.');

    cancelMockBooking(b, reason, new Date().toISOString());
    return HttpResponse.json({ data: b });
  }),

  http.get(`${API}/admin/search`, ({ request }) => {
    const q = (new URL(request.url).searchParams.get('q') || '').trim().toLowerCase();
    const matches = (value) => String(value || '').toLowerCase().includes(q);
    const data = q ? [
      ...MOCK_RIDES.filter(r => [r.id, r.from, r.to].some(matches)).slice(0, 5).map(r => ({ type: 'ride', id: r.id, label: `${r.id}: ${r.from} - ${r.to}`, path: `/rides/${r.id}` })),
      ...MOCK_BOOKINGS.filter(b => [b.id, b.rideId, b.route].some(matches)).slice(0, 5).map(b => ({ type: 'booking', id: b.id, label: `${b.id}: ${b.route}`, path: `/bookings?q=${b.id}` })),
    ] : [];
    return HttpResponse.json({ data, meta: { total: data.length } });
  }),

  // GET /admin/live/rides (P13)
  http.get(`${API}/admin/live/rides`, ({ request }) => {
    const p = new URL(request.url).searchParams;
    const filter = p.get('filter') || 'all';
    const role = request.headers.get('x-dev-role') || 'super_admin';
    const countsOnly = role === 'operations' || role === 'analyst';

    const activeRides = MOCK_RIDES.filter((r) => r.status === 'in_progress').filter((r) => {
      if (filter === 'sos') return r.tracking.hasSos;
      if (filter === 'delayed') return r.tracking.delayed;
      if (filter === 'instant_join') return r.modes.includes('instant_join');
      if (filter === 'women_only') return r.preference === 'women_only';
      return true;
    });

    const data = (countsOnly ? [] : activeRides)
      .map((r) => {
        const bgExpires = MOCK_BREAK_GLASS.get(`${role}:${r.id}`);
        const breakGlassActive = Boolean(bgExpires && bgExpires > Date.now());
        const exact = !countsOnly && (r.tracking.hasSos || breakGlassActive);
        const pos = exact ? r.tracking.exactPosition : r.tracking.approxPosition;
        const lastUpdateAgeSec = r.tracking.lastUpdateAt
          ? Math.max(1, Math.round((Date.now() - Date.parse(r.tracking.lastUpdateAt)) / 1000))
          : r.tracking.lastGapSeconds;

        return {
          rideId: r.id,
          from: r.from,
          to: r.to,
          driver: countsOnly ? { id: r.driver.id, name: `Driver ${r.driver.id}` } : r.driver,
          passengerCount: r.seatsBooked,
          seatsTotal: r.seatsTotal,
          estimatedArrivalAt: r.estimatedArrivalAt,
          nextStop: r.tracking.nextStop,
          lastUpdateAgeSec,
          status: r.tracking.hasSos ? 'sos' : r.tracking.delayed ? 'delayed' : 'normal',
          hasSos: r.tracking.hasSos,
          sosId: r.tracking.sosId,
          delayed: r.tracking.delayed,
          modes: r.modes,
          preference: r.preference,
          position: countsOnly ? null : pos,
          approximate: !exact,
          breakGlassActive,
          breakGlassExpiresAt: breakGlassActive ? new Date(bgExpires).toISOString() : null,
          routePoints: countsOnly ? [] : r.stops.map((s) => [s.lat, s.lng]),
          stops: countsOnly ? [] : r.stops,
        };
      })
      .sort((a, b) => {
        const rank = (x) => (x.hasSos ? 0 : x.delayed ? 1 : 2);
        return rank(a) - rank(b);
      });

    return HttpResponse.json({
      data,
      meta: {
        total: data.length,
        countsOnly,
        counts: {
          all: MOCK_RIDES.filter((r) => r.status === 'in_progress').length,
          sos: MOCK_RIDES.filter((r) => r.status === 'in_progress' && r.tracking.hasSos).length,
          delayed: MOCK_RIDES.filter((r) => r.status === 'in_progress' && r.tracking.delayed).length,
          instant_join: MOCK_RIDES.filter((r) => r.status === 'in_progress' && r.modes.includes('instant_join')).length,
          women_only: MOCK_RIDES.filter((r) => r.status === 'in_progress' && r.preference === 'women_only').length,
        },
        updatedAt: new Date().toISOString(),
      },
    });
  }),

  // POST /admin/live/:rideId/break-glass (P13)
  http.post(`${API}/admin/live/:rideId/break-glass`, async ({ params, request }) => {
    const role = request.headers.get('x-dev-role') || 'super_admin';
    if (!['super_admin', 'safety'].includes(role)) return fail(403, 'FORBIDDEN', 'Access denied');
    const ride = MOCK_RIDES.find((r) => r.id === params.rideId);
    if (!ride) return fail(404, 'NOT_FOUND', 'Ride not found');
    const body = await request.json();
    const reason = String(body?.reason || '').trim();
    if (reason.length < 5) return fail(400, 'VALIDATION_ERROR', 'A written reason of at least 5 characters is required.');

    const expiresAt = Date.now() + 15 * 60 * 1000;
    MOCK_BREAK_GLASS.set(`${role}:${ride.id}`, expiresAt);
    return HttpResponse.json({
      data: {
        rideId: ride.id,
        position: ride.tracking.exactPosition,
        approximate: false,
        expiresAt: new Date(expiresAt).toISOString(),
        reason,
      },
    });
  }),
];
