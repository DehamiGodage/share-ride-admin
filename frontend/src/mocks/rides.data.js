/*
  Invented mock data for Developer 3 pages (P10 Rides, P11 Ride detail, P12 Bookings, P13 Live monitoring).
  Used only when VITE_USE_MOCKS=true.
*/

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const CITIES = {
  Colombo: { lat: 6.9271, lng: 79.8612 },
  Kadawatha: { lat: 7.0019, lng: 79.9522 },
  Kegalle: { lat: 7.2513, lng: 80.3464 },
  Kandy: { lat: 7.2906, lng: 80.6337 },
  Galle: { lat: 6.0535, lng: 80.221 },
  Matara: { lat: 5.9549, lng: 80.555 },
  Kalutara: { lat: 6.5854, lng: 79.9607 },
  Negombo: { lat: 7.2008, lng: 79.8737 },
  Kurunegala: { lat: 7.4863, lng: 80.3647 },
  Dambulla: { lat: 7.8742, lng: 80.6511 },
  Anuradhapura: { lat: 8.3114, lng: 80.4037 },
  Ratnapura: { lat: 6.7056, lng: 80.3847 },
  Ella: { lat: 6.8667, lng: 81.0466 },
  Badulla: { lat: 6.9934, lng: 81.055 },
};

const ROUTE_TEMPLATES = [
  {
    cities: ['Matara', 'Galle', 'Kalutara', 'Colombo'],
    distancesKm: [0, 44, 118, 160],
    durationMin: 175,
    basePrice: 1250,
  },
  {
    cities: ['Colombo', 'Kadawatha', 'Kegalle', 'Kandy'],
    distancesKm: [0, 18, 78, 116],
    durationMin: 165,
    basePrice: 980,
  },
  {
    cities: ['Colombo', 'Kurunegala', 'Dambulla', 'Anuradhapura'],
    distancesKm: [0, 94, 148, 205],
    durationMin: 245,
    basePrice: 1550,
  },
  {
    cities: ['Negombo', 'Colombo', 'Galle'],
    distancesKm: [0, 38, 155],
    durationMin: 165,
    basePrice: 1180,
  },
  {
    cities: ['Colombo', 'Ratnapura', 'Ella', 'Badulla'],
    distancesKm: [0, 101, 205, 228],
    durationMin: 310,
    basePrice: 1750,
  },
  {
    cities: ['Kandy', 'Kegalle', 'Colombo'],
    distancesKm: [0, 38, 116],
    durationMin: 160,
    basePrice: 950,
  },
];

const DRIVERS = [
  { id: 'USR-1001', name: 'Nimal Perera', rating: 4.9, reliability: 98, vehicle: { plate: 'WP CAB-4821', type: 'car', make: 'Toyota Prius', colour: 'Silver', seats: 4, ac: true, luggage: 'Medium (2 bags)' } },
  { id: 'USR-1004', name: 'Kavindi Silva', rating: 4.8, reliability: 96, vehicle: { plate: 'WP KQ-9104', type: 'car', make: 'Honda Fit', colour: 'Pearl White', seats: 3, ac: true, luggage: 'Small (1 bag)' } },
  { id: 'USR-1007', name: 'Ruwan Bandara', rating: 4.6, reliability: 92, vehicle: { plate: 'CP BAA-3318', type: 'van', make: 'Toyota Noah', colour: 'Dark Blue', seats: 6, ac: true, luggage: 'Large (5 bags)' } },
  { id: 'USR-1010', name: 'Tharindu Rathnayake', rating: 4.7, reliability: 94, vehicle: { plate: 'SP CBF-7742', type: 'suv', make: 'Mitsubishi Outlander', colour: 'Grey', seats: 4, ac: true, luggage: 'Large (4 bags)' } },
  { id: 'USR-1013', name: 'Dilini Herath', rating: 4.9, reliability: 99, vehicle: { plate: 'WP CAK-1180', type: 'car', make: 'Suzuki WagonR', colour: 'Indigo', seats: 3, ac: true, luggage: 'Small (2 bags)' } },
  { id: 'USR-1016', name: 'Chamara Gunawardena', rating: 4.4, reliability: 87, vehicle: { plate: 'NW KQ-5520', type: 'car', make: 'Toyota Axio', colour: 'Black', seats: 4, ac: true, luggage: 'Medium (2 bags)' } },
];

const PASSENGERS = [
  { id: 'USR-2001', name: 'Nethmi Jayasinghe' },
  { id: 'USR-2002', name: 'Kasun Fernando' },
  { id: 'USR-2003', name: 'Sanduni Wickramasinghe' },
  { id: 'USR-2004', name: 'Hiruni Dissanayake' },
  { id: 'USR-2005', name: 'Isuru Senanayake' },
  { id: 'USR-2006', name: 'Amaya Jayawardena' },
  { id: 'USR-2007', name: 'Lahiru Madushanka' },
  { id: 'USR-2008', name: 'Sachini Karunaratne' },
];

const STATUS_SEQUENCE = [
  'in_progress', 'in_progress', 'in_progress', 'in_progress', 'in_progress',
  'published', 'published', 'published', 'published', 'published', 'published', 'published',
  'completed', 'completed', 'completed', 'completed', 'completed',
  'cancelled', 'cancelled', 'cancelled',
  'draft', 'draft',
];

const roundTo10 = (v) => Math.max(50, Math.round(v / 10) * 10);
const roundApproxCoord = (val) => Math.round(val * 100) / 100; // ~1.1 km grid

const now = Date.now();

export const MOCK_RIDES = [];
export const MOCK_BOOKINGS = [];

let bkCounter = 4100;

for (let i = 0; i < 28; i += 1) {
  const tpl = ROUTE_TEMPLATES[i % ROUTE_TEMPLATES.length];
  const driver = DRIVERS[i % DRIVERS.length];
  const status = STATUS_SEQUENCE[i % STATUS_SEQUENCE.length];
  const id = `R-${5501 + i}`;
  const seatsTotal = driver.vehicle.seats;
  const pricePerSeat = tpl.basePrice + (i % 3) * 50;

  let departureAt;
  if (status === 'in_progress') {
    departureAt = new Date(now - (35 + (i % 4) * 20) * MIN).toISOString();
  } else if (status === 'published' || status === 'draft') {
    departureAt = new Date(now + (2 + i) * HOUR).toISOString();
  } else {
    departureAt = new Date(now - (1 + (i % 10)) * DAY).toISOString();
  }

  const createdAt = new Date(Date.parse(departureAt) - (18 + (i % 12)) * HOUR).toISOString();
  const estimatedArrivalAt = new Date(Date.parse(departureAt) + tpl.durationMin * MIN).toISOString();

  const modes =
    i % 5 === 0
      ? ['instant_join']
      : i % 4 === 0
        ? ['advance', 'instant_join', 'entire_ride']
        : i % 3 === 0
          ? ['advance', 'instant_join']
          : ['advance'];

  const preference = i % 7 === 0 ? 'women_only' : i % 11 === 0 ? 'men_only' : 'anyone';
  const isSeries = i % 4 === 0;
  const flagged = i === 1 || i === 6 || i === 14;

  // Build stops with coordinates & durations
  const stops = tpl.cities.map((city, idx) => {
    const c = CITIES[city];
    const progress = tpl.distancesKm[idx] / tpl.distancesKm[tpl.distancesKm.length - 1];
    const eta = new Date(Date.parse(departureAt) + progress * tpl.durationMin * MIN).toISOString();
    return {
      id: `${id}-S${idx + 1}`,
      order: idx + 1,
      name: city,
      lat: c.lat,
      lng: c.lng,
      durationMin: idx === 0 || idx === tpl.cities.length - 1 ? 0 : 5 + (idx % 2) * 5,
      eta,
      type: idx === 0 ? 'origin' : idx === tpl.cities.length - 1 ? 'destination' : 'stop',
    };
  });

  // Segment seats along each adjacent stop pair
  const segmentSeats = [];
  for (let s = 0; s < stops.length - 1; s += 1) {
    const overbooked = i === 1 && s === 1; // Deliberate integrity flag on R-5502
    const booked =
      status === 'draft'
        ? 0
        : overbooked
          ? seatsTotal + 1
          : Math.min(seatsTotal, (i + s) % (seatsTotal + 1));
    segmentSeats.push({
      segmentId: `${id}-SEG-${s + 1}`,
      from: stops[s].name,
      to: stops[s + 1].name,
      totalSeats: seatsTotal,
      bookedSeats: booked,
      freeSeats: seatsTotal - booked,
      overbooked,
    });
  }

  const maxBooked = segmentSeats.reduce((m, seg) => Math.max(m, seg.bookedSeats), 0);

  // Create 1-3 bookings per non-draft ride
  const rideBookings = [];
  const bookingCountForRide = status === 'draft' ? 0 : 1 + (i % 3);
  for (let b = 0; b < bookingCountForRide; b += 1) {
    bkCounter += 1;
    const bkId = `BK-${bkCounter}`;
    const passenger = PASSENGERS[(i * 2 + b) % PASSENGERS.length];
    const pickupIdx = b % (stops.length - 1);
    const dropIdx = Math.min(stops.length - 1, pickupIdx + 1 + (b % (stops.length - 1 - pickupIdx)));
    const pickup = stops[pickupIdx];
    const dropoff = stops[dropIdx];

    const totalDist = tpl.distancesKm[tpl.distancesKm.length - 1];
    const passDist = tpl.distancesKm[dropIdx] - tpl.distancesKm[pickupIdx];
    const farePerSeat = roundTo10((pricePerSeat * passDist) / totalDist);
    const seats = 1 + ((i + b) % 2);
    const mode = modes.includes('instant_join') && b === 0 ? 'instant_join' : modes.includes('entire_ride') && b === 1 ? 'entire_ride' : 'advance';

    let bkStatus = 'accepted';
    if (status === 'completed') bkStatus = b === 2 ? 'no_show' : 'completed';
    else if (status === 'cancelled') bkStatus = 'cancelled';
    else if (status === 'in_progress') bkStatus = b === 0 ? 'picked_up' : 'accepted';
    else if (status === 'published') bkStatus = b === 0 ? 'requested' : b === 1 ? 'accepted' : 'expired';

    // Deliberate un-expired request on R-5506 for integrity check
    const staleRequested = i === 5 && b === 0;
    const requestedAt = new Date(bkStatus === 'requested' && !staleRequested ? now - 10 * 1000 : Date.parse(departureAt) - (4 - b) * HOUR).toISOString();
    let expiresAt = null;
    if (bkStatus === 'requested') {
      expiresAt = staleRequested
        ? new Date(now - 25 * MIN).toISOString()
        : mode === 'instant_join'
          ? new Date(now + 110 * 1000).toISOString()
          : new Date(now + 24 * MIN).toISOString();
    } else if (bkStatus === 'expired') {
      expiresAt = new Date(now - 90 * MIN).toISOString();
    }

    const cancelledBy = bkStatus === 'cancelled' ? (b % 2 === 0 ? 'driver' : 'passenger') : null;
    const cancellationReason =
      bkStatus === 'cancelled'
        ? cancelledBy === 'driver'
          ? 'Vehicle maintenance issue'
          : 'Change of travel plans'
        : null;

    const bk = {
      id: bkId,
      rideId: id,
      route: `${tpl.cities[0]} → ${tpl.cities[tpl.cities.length - 1]}`,
      passenger: { id: passenger.id, name: passenger.name },
      driver: { id: driver.id, name: driver.name },
      pickup: pickup.name,
      dropoff: dropoff.name,
      pickupCoords: { lat: pickup.lat, lng: pickup.lng },
      dropoffCoords: { lat: dropoff.lat, lng: dropoff.lng },
      segments: stops.slice(pickupIdx, dropIdx).map((st, idx) => `${st.name} → ${stops[pickupIdx + idx + 1].name}`),
      seats,
      farePerSeat,
      fareTotal: farePerSeat * seats,
      fareCalculation: {
        pricePerSeat,
        passengerDistanceKm: passDist,
        totalDistanceKm: totalDist,
        roundedFarePerSeat: farePerSeat,
      },
      mode,
      status: bkStatus,
      requestedAt,
      expiresAt,
      driverResponseSeconds: bkStatus === 'requested' ? null : 45 + ((i + b) * 37) % 900,
      cancelledBy,
      cancellationReason,
      pinConfirmed: bkStatus === 'picked_up' || bkStatus === 'completed',
      staleRequested,
      timeline: [
        { id: `${bkId}-t1`, title: 'Booking requested', by: passenger.name, at: requestedAt },
        ...(bkStatus !== 'requested' && bkStatus !== 'expired'
          ? [{
              id: `${bkId}-t2`,
              title: bkStatus === 'cancelled' ? 'Booking cancelled' : 'Booking accepted',
              by: bkStatus === 'cancelled' ? (cancelledBy === 'driver' ? driver.name : passenger.name) : driver.name,
              at: new Date(Date.parse(requestedAt) + 4 * MIN).toISOString(),
              note: cancellationReason || undefined,
            }]
          : []),
        ...(bkStatus === 'picked_up' || bkStatus === 'completed'
          ? [{
              id: `${bkId}-t3`,
              title: 'Passenger picked up (ride PIN confirmed)',
              by: driver.name,
              at: departureAt,
            }]
          : []),
        ...(bkStatus === 'completed'
          ? [{
              id: `${bkId}-t4`,
              title: 'Trip completed',
              by: 'System',
              at: estimatedArrivalAt,
            }]
          : []),
        ...(bkStatus === 'expired'
          ? [{
              id: `${bkId}-t2e`,
              title: 'Request expired (no driver response)',
              by: 'System',
              at: expiresAt,
            }]
          : []),
      ],
      notificationsSent: [
        { id: `${bkId}-n1`, event: 'request_received', channel: 'push', status: 'delivered', at: requestedAt },
        ...(bkStatus !== 'requested'
          ? [{ id: `${bkId}-n2`, event: bkStatus === 'cancelled' ? 'booking_cancelled' : 'request_accepted', channel: 'push', status: 'delivered', at: new Date(Date.parse(requestedAt) + 4 * MIN).toISOString() }]
          : []),
      ],
    };

    MOCK_BOOKINGS.push(bk);
    rideBookings.push(bk);
  }

  // Live tracking state for in_progress rides
  const hasSos = id === 'R-5501';
  const isDelayed = id === 'R-5503' || id === 'R-5504';
  const trackingGapSeconds = id === 'R-5504' ? 95 : 8 + (i % 15);
  const midStop = stops[Math.min(1, stops.length - 1)];
  const exactLat = (stops[0].lat + midStop.lat) / 2 + (i % 3) * 0.015;
  const exactLng = (stops[0].lng + midStop.lng) / 2 + (i % 2) * 0.015;

  const integrityIssues = [];
  if (segmentSeats.some((s) => s.overbooked)) {
    integrityIssues.push({
      code: 'OVERBOOKING',
      severity: 'high',
      message: 'One or more segments have more booked seats than vehicle capacity (NFR-03).',
    });
  }
  if (rideBookings.some((b) => b.staleRequested)) {
    integrityIssues.push({
      code: 'EXPIRED_REQUEST_STALE',
      severity: 'medium',
      message: 'A pending request passed its expiry timestamp without transitioning to Expired (BR-10).',
    });
  }
  if (status === 'in_progress' && trackingGapSeconds > 60) {
    integrityIssues.push({
      code: 'TRACKING_GAP',
      severity: 'medium',
      message: `No location update received for ${trackingGapSeconds} seconds (> 60 s threshold).`,
    });
  }

  MOCK_RIDES.push({
    id,
    driver: { id: driver.id, name: driver.name, rating: driver.rating, reliability: driver.reliability },
    vehicle: driver.vehicle,
    from: tpl.cities[0],
    to: tpl.cities[tpl.cities.length - 1],
    stopCount: stops.length,
    stops,
    segmentSeats,
    departureAt,
    estimatedArrivalAt,
    distanceKm: tpl.distancesKm[tpl.distancesKm.length - 1],
    durationMin: tpl.durationMin,
    seatsBooked: Math.min(seatsTotal, maxBooked),
    seatsTotal,
    pricePerSeat,
    recommendedRange: { min: roundTo10(pricePerSeat * 0.85), max: roundTo10(pricePerSeat * 1.15) },
    sampleFares: stops.slice(0, -1).map((st, idx) => {
      const next = stops[idx + 1];
      const segDist = tpl.distancesKm[idx + 1] - tpl.distancesKm[idx];
      return {
        from: st.name,
        to: next.name,
        distanceKm: segDist,
        fare: roundTo10((pricePerSeat * segDist) / tpl.distancesKm[tpl.distancesKm.length - 1]),
      };
    }),
    status,
    modes,
    preference,
    entireRideAllowed: modes.includes('entire_ride'),
    isSeries,
    seriesId: isSeries ? `SER-${100 + (i % 5)}` : null,
    seriesLabel: isSeries ? (i % 8 === 0 ? 'Daily commute (Mon–Fri)' : 'Return trip') : null,
    bookingsCount: rideBookings.length,
    hasBookings: rideBookings.length > 0,
    flagged,
    flagReason: flagged ? 'Unusual segment pricing variance flagged for review' : null,
    cancellationReason: status === 'cancelled' ? 'Driver reported unexpected road closure' : null,
    createdAt,
    tracking: {
      updatesCount: status === 'draft' || status === 'published' ? 0 : 48 + i * 7,
      lastUpdateAt: status === 'in_progress' ? new Date(now - trackingGapSeconds * 1000).toISOString() : status === 'completed' ? estimatedArrivalAt : null,
      gapOver60s: status === 'in_progress' && trackingGapSeconds > 60,
      lastGapSeconds: trackingGapSeconds,
      exactPosition: { lat: exactLat, lng: exactLng },
      approxPosition: { lat: roundApproxCoord(exactLat), lng: roundApproxCoord(exactLng) },
      hasSos,
      sosId: hasSos ? 'SOS-0042' : null,
      delayed: isDelayed,
      nextStop: stops[Math.min(1, stops.length - 1)]?.name || tpl.cities[tpl.cities.length - 1],
    },
    integrityIssues,
    linkedRatings: status === 'completed' ? [{ id: `RAT-${800 + i}`, from: PASSENGERS[i % PASSENGERS.length].name, score: 5 - (i % 2), comment: 'Smooth ride and punctual departure.', createdAt: estimatedArrivalAt }] : [],
    linkedReports: hasSos ? [{ id: 'RPT-0310', category: 'Safety', priority: 'high', status: 'open', createdAt }] : [],
    linkedNotifications: [
      { id: `NTF-${900 + i}`, event: 'ride_published', channel: 'push', status: 'delivered', createdAt },
    ],
    timeline: [
      { id: `${id}-tl1`, title: 'Ride draft created', by: driver.name, at: createdAt },
      ...(status !== 'draft' ? [{ id: `${id}-tl2`, title: 'Ride published', by: driver.name, at: new Date(Date.parse(createdAt) + 12 * MIN).toISOString() }] : []),
      ...(status === 'in_progress' || status === 'completed' ? [{ id: `${id}-tl3`, title: 'Journey started', by: driver.name, at: departureAt }] : []),
      ...(status === 'completed' ? [{ id: `${id}-tl4`, title: 'Journey completed', by: 'System', at: estimatedArrivalAt }] : []),
      ...(status === 'cancelled' ? [{ id: `${id}-tl5`, title: 'Ride cancelled', by: driver.name, at: new Date(Date.parse(departureAt) - 30 * MIN).toISOString(), note: 'Driver reported unexpected road closure' }] : []),
    ],
  });
}

// Track active break-glass sessions in mock memory: rideId -> expiresAtMs
export const MOCK_BREAK_GLASS = new Map();
