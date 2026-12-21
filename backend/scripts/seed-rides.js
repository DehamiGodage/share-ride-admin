/*
  Seeds the DEVELOPMENT database with invented rides, ride_stops, segment_seats and bookings
  for P10, P11, P12, P13 and P21.

    npm run seed:rides

  SAFETY:
  - Refuses to run unless the database name ends with "_dev".
  - Deletes only records with rideCode starting with "R-55" or bookingCode starting with "BK-41".
*/

import 'dotenv/config';
import mongoose from 'mongoose';
import { Booking, Ride, RideStop, SegmentSeat } from '../src/modules/rides/rides.model.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const roundTo10 = (v) => Math.max(50, Math.round(v / 10) * 10);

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
  Anuradhapura: { lat: 8.3114, lng: 80.4037 },
};

const ROUTES = [
  { cities: ['Matara', 'Galle', 'Kalutara', 'Colombo'], km: [0, 44, 118, 160], dur: 175, price: 1250 },
  { cities: ['Colombo', 'Kadawatha', 'Kegalle', 'Kandy'], km: [0, 18, 78, 116], dur: 165, price: 980 },
  { cities: ['Colombo', 'Kurunegala', 'Anuradhapura'], km: [0, 94, 205], dur: 245, price: 1550 },
  { cities: ['Negombo', 'Colombo', 'Galle'], km: [0, 38, 155], dur: 165, price: 1180 },
];

const DRIVERS = [
  { id: 'USR-1001', name: 'Nimal Perera', rating: 4.9, reliability: 98, vehicle: { plate: 'WP CAB-4821', type: 'car', make: 'Toyota Prius', colour: 'Silver', seats: 4, ac: true, luggage: 'Medium' } },
  { id: 'USR-1004', name: 'Kavindi Silva', rating: 4.8, reliability: 96, vehicle: { plate: 'WP KQ-9104', type: 'car', make: 'Honda Fit', colour: 'White', seats: 3, ac: true, luggage: 'Small' } },
  { id: 'USR-1007', name: 'Ruwan Bandara', rating: 4.6, reliability: 92, vehicle: { plate: 'CP BAA-3318', type: 'van', make: 'Toyota Noah', colour: 'Blue', seats: 6, ac: true, luggage: 'Large' } },
];

const PASSENGERS = [
  { id: 'USR-2001', name: 'Nethmi Jayasinghe' },
  { id: 'USR-2002', name: 'Kasun Fernando' },
  { id: 'USR-2003', name: 'Sanduni Wickramasinghe' },
  { id: 'USR-2004', name: 'Hiruni Dissanayake' },
];

async function main() {
  if (!process.env.MONGO_URL) throw new Error('MONGO_URL is not set in backend/.env');

  await mongoose.connect(process.env.MONGO_URL, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: false,
    autoCreate: false,
  });

  const dbName = mongoose.connection.name;
  if (!dbName.endsWith('_dev')) {
    throw new Error(`Refusing to seed "${dbName}". Only databases ending with "_dev" may be seeded.`);
  }

  await Promise.all([
    Ride.deleteMany({ rideCode: /^R-55/ }),
    RideStop.deleteMany({ rideCode: /^R-55/ }),
    SegmentSeat.deleteMany({ rideCode: /^R-55/ }),
    Booking.deleteMany({ bookingCode: /^BK-41/ }),
  ]);

  const now = Date.now();
  const statuses = ['in_progress', 'in_progress', 'in_progress', 'published', 'published', 'completed', 'completed', 'cancelled', 'draft'];
  let bkNum = 4100;

  for (let i = 0; i < 18; i += 1) {
    const tpl = ROUTES[i % ROUTES.length];
    const driver = DRIVERS[i % DRIVERS.length];
    const status = statuses[i % statuses.length];
    const rideCode = `R-${5501 + i}`;
    const seatsTotal = driver.vehicle.seats;
    const pricePerSeat = tpl.price + (i % 3) * 50;

    const departureAt = new Date(
      status === 'in_progress'
        ? now - 40 * MIN
        : status === 'published' || status === 'draft'
          ? now + (3 + i) * HOUR
          : now - (1 + (i % 6)) * DAY
    );
    const estimatedArrivalAt = new Date(departureAt.getTime() + tpl.dur * MIN);
    const createdAt = new Date(departureAt.getTime() - 16 * HOUR);

    const midLat = (CITIES[tpl.cities[0]].lat + CITIES[tpl.cities[1]].lat) / 2;
    const midLng = (CITIES[tpl.cities[0]].lng + CITIES[tpl.cities[1]].lng) / 2;

    const rideDoc = await Ride.create({
      rideCode,
      driverId: driver.id,
      driverSnapshot: { name: driver.name, rating: driver.rating, reliability: driver.reliability },
      vehicle: driver.vehicle,
      from: tpl.cities[0],
      to: tpl.cities[tpl.cities.length - 1],
      stopCount: tpl.cities.length,
      departureAt,
      estimatedArrivalAt,
      distanceKm: tpl.km[tpl.km.length - 1],
      durationMin: tpl.dur,
      seatsBooked: status === 'draft' ? 0 : Math.min(seatsTotal, 1 + (i % seatsTotal)),
      seatsTotal,
      pricePerSeat,
      recommendedRange: { min: roundTo10(pricePerSeat * 0.85), max: roundTo10(pricePerSeat * 1.15) },
      sampleFares: tpl.cities.slice(0, -1).map((c, idx) => ({
        from: c,
        to: tpl.cities[idx + 1],
        distanceKm: tpl.km[idx + 1] - tpl.km[idx],
        fare: roundTo10((pricePerSeat * (tpl.km[idx + 1] - tpl.km[idx])) / tpl.km[tpl.km.length - 1]),
      })),
      status,
      modes: i % 3 === 0 ? ['advance', 'instant_join'] : ['advance'],
      preference: i % 7 === 0 ? 'women_only' : 'anyone',
      entireRideAllowed: i % 4 === 0,
      isSeries: i % 4 === 0,
      seriesId: i % 4 === 0 ? `SER-${100 + i}` : null,
      seriesLabel: i % 4 === 0 ? 'Daily commute' : null,
      bookingsCount: status === 'draft' ? 0 : 1,
      hasBookings: status !== 'draft',
      flagged: i === 1,
      hasSos: i === 0,
      sosId: i === 0 ? 'SOS-0042' : null,
      delayed: i === 2,
      tracking: {
        updatesCount: status === 'in_progress' ? 54 : 0,
        lastUpdateAt: status === 'in_progress' ? new Date(now - (i === 2 ? 95 : 10) * 1000) : null,
        lastGapSeconds: i === 2 ? 95 : 10,
        exactPosition: { lat: midLat, lng: midLng },
        nextStop: tpl.cities[1],
      },
      timeline: [
        { id: `${rideCode}-t1`, title: 'Ride published', by: driver.name, at: createdAt },
      ],
      createdAt,
      updatedAt: createdAt,
    });

    await RideStop.insertMany(
      tpl.cities.map((c, idx) => ({
        rideId: rideDoc._id,
        rideCode,
        order: idx + 1,
        name: c,
        lat: CITIES[c].lat,
        lng: CITIES[c].lng,
        durationMin: idx === 0 || idx === tpl.cities.length - 1 ? 0 : 5,
        eta: new Date(departureAt.getTime() + (tpl.km[idx] / tpl.km[tpl.km.length - 1]) * tpl.dur * MIN),
        type: idx === 0 ? 'origin' : idx === tpl.cities.length - 1 ? 'destination' : 'stop',
      }))
    );

    await SegmentSeat.insertMany(
      tpl.cities.slice(0, -1).map((c, idx) => {
        const booked = status === 'draft' ? 0 : i === 1 && idx === 0 ? seatsTotal + 1 : 1;
        return {
          rideId: rideDoc._id,
          rideCode,
          segmentId: `${rideCode}-SEG-${idx + 1}`,
          order: idx + 1,
          from: c,
          to: tpl.cities[idx + 1],
          totalSeats: seatsTotal,
          bookedSeats: booked,
          freeSeats: seatsTotal - booked,
        };
      })
    );

    if (status !== 'draft') {
      bkNum += 1;
      const p = PASSENGERS[i % PASSENGERS.length];
      const bkStatus = status === 'completed' ? 'completed' : status === 'cancelled' ? 'cancelled' : status === 'in_progress' ? 'picked_up' : 'requested';
      const requestedAt = bkStatus === 'requested' ? new Date(now - 10 * 1000) : new Date(departureAt.getTime() - 2 * HOUR);
      await Booking.create({
        bookingCode: `BK-${bkNum}`,
        rideId: rideDoc._id,
        rideCode,
        route: `${tpl.cities[0]} → ${tpl.cities[tpl.cities.length - 1]}`,
        passengerId: p.id,
        passengerName: p.name,
        driverId: driver.id,
        driverName: driver.name,
        pickup: tpl.cities[0],
        dropoff: tpl.cities[1],
        pickupCoords: CITIES[tpl.cities[0]],
        dropoffCoords: CITIES[tpl.cities[1]],
        segments: [`${tpl.cities[0]} → ${tpl.cities[1]}`],
        seats: 1,
        farePerSeat: roundTo10((pricePerSeat * tpl.km[1]) / tpl.km[tpl.km.length - 1]),
        fareTotal: roundTo10((pricePerSeat * tpl.km[1]) / tpl.km[tpl.km.length - 1]),
        fareCalculation: {
          pricePerSeat,
          passengerDistanceKm: tpl.km[1],
          totalDistanceKm: tpl.km[tpl.km.length - 1],
          roundedFarePerSeat: roundTo10((pricePerSeat * tpl.km[1]) / tpl.km[tpl.km.length - 1]),
        },
        mode: i % 3 === 0 ? 'instant_join' : 'advance',
        status: bkStatus,
        requestedAt,
        expiresAt: bkStatus === 'requested' ? new Date(requestedAt.getTime() + (i % 3 === 0 ? 2 : 30) * MIN) : null,
        cancelledBy: bkStatus === 'cancelled' ? 'driver' : null,
        cancellationReason: bkStatus === 'cancelled' ? 'Vehicle maintenance' : null,
        pinConfirmed: bkStatus === 'picked_up' || bkStatus === 'completed',
      });
    }
  }

  console.log(`[seed] Seeded 18 rides and bookings in "${dbName}"`);
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
