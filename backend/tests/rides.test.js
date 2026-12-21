import mongoose from 'mongoose';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { Booking, Ride, RideStop, SegmentSeat } from '../src/modules/rides/rides.model.js';
import {
  buildRideFilter, computeIntegrityIssues, parseSort, toRideListItem,
} from '../src/modules/rides/rides.routes.js';

const sampleRide = {
  _id: '6650b1b2c3d4e5f601234561',
  rideCode: 'R-5501',
  driverId: 'USR-1001',
  driverSnapshot: { name: 'Nimal Perera', rating: 4.9, reliability: 98 },
  vehicle: { plate: 'WP CAB-4821', type: 'car', make: 'Toyota Prius', colour: 'Silver', seats: 4, ac: true, luggage: 'Medium' },
  from: 'Matara',
  to: 'Colombo',
  stopCount: 3,
  departureAt: new Date('2026-11-20T07:00:00Z'),
  estimatedArrivalAt: new Date('2026-11-20T09:55:00Z'),
  distanceKm: 160,
  durationMin: 175,
  seatsBooked: 2,
  seatsTotal: 4,
  pricePerSeat: 1250,
  status: 'published',
  modes: ['advance', 'instant_join'],
  preference: 'anyone',
  bookingsCount: 1,
  flagged: false,
  tracking: { updatesCount: 12, lastUpdateAt: new Date('2026-11-20T07:30:00Z'), lastGapSeconds: 10 },
  createdAt: new Date('2026-11-19T10:00:00Z'),
};

function fakeRideList(rows) {
  const chain = { sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn().mockResolvedValue(rows) };
  ['sort', 'skip', 'limit'].forEach((m) => chain[m].mockReturnValue(chain));
  vi.spyOn(Ride, 'find').mockReturnValue(chain);
  vi.spyOn(Ride, 'countDocuments').mockResolvedValue(rows.length);
  return chain;
}

function fakeFindOne(model, doc) {
  vi.spyOn(model, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue(doc) });
}

function fakeOrderedFind(model, rows) {
  const chain = { sort: vi.fn(), lean: vi.fn().mockResolvedValue(rows) };
  chain.sort.mockReturnValue(chain);
  vi.spyOn(model, 'find').mockReturnValue(chain);
  return chain;
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Rides helpers', () => {
  it('anonymises driver names when scope is anonymised (Analyst)', () => {
    const item = toRideListItem(sampleRide, true);
    expect(item.driver.name).toBe('Driver USR-1001');
    expect(item.driver.name).not.toContain('Nimal');
  });

  it('parses allowed sort fields and falls back safely', () => {
    expect(parseSort('pricePerSeat:asc')).toEqual({ pricePerSeat: 1, _id: 1 });
    expect(parseSort('constructor:asc')).toEqual({ departureAt: -1, _id: -1 });
  });

  it('builds combined $and filters and rejects inverted dates', () => {
    const filter = buildRideFilter({ tab: 'published', preference: 'women_only', bookingMode: 'both' });
    expect(filter.$and).toHaveLength(3);
    expect(() => buildRideFilter({ dateFrom: '2026-11-25', dateTo: '2026-11-20' })).toThrow(/on or before/);
  });

  it('detects overbooking, stale requests and tracking gaps > 60s', () => {
    const now = Date.parse('2026-11-20T08:00:00Z');
    const issues = computeIntegrityIssues(
      { status: 'in_progress', tracking: { lastGapSeconds: 95 } },
      [{ totalSeats: 4, bookedSeats: 5 }],
      [{ status: 'requested', expiresAt: new Date('2026-11-20T07:50:00Z') }],
      now
    );
    expect(issues.map((i) => i.code)).toEqual(['OVERBOOKING', 'EXPIRED_REQUEST_STALE', 'TRACKING_GAP']);
  });
});

describe('GET /admin/rides', () => {
  it('returns paged rides and tab counts', async () => {
    fakeRideList([sampleRide]);
    const res = await request(app).get('/admin/rides?limit=25&page=1');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ id: 'R-5501', from: 'Matara', to: 'Colombo' });
    expect(res.body.data[0].driver.name).toBe('Nimal Perera');
    expect(Object.keys(res.body.meta.counts)).toEqual(['published', 'in_progress', 'completed', 'cancelled', 'draft', 'all']);
  });

  it('anonymises driver name for Analyst role', async () => {
    fakeRideList([sampleRide]);
    const res = await request(app).get('/admin/rides').set('x-dev-role', 'analyst');
    expect(res.status).toBe(200);
    expect(res.body.data[0].driver.name).toBe('Driver USR-1001');
  });
});

describe('GET /admin/rides/summary', () => {
  it('returns summary counts for Dashboard', async () => {
    vi.spyOn(Ride, 'countDocuments').mockResolvedValue(4);
    vi.spyOn(Booking, 'countDocuments').mockResolvedValue(10);
    const res = await request(app).get('/admin/rides/summary');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('inProgress');
    expect(res.body.data).toHaveProperty('publishedToday');
    expect(res.body.data).toHaveProperty('acceptanceRate');
    expect(res.body.data).toHaveProperty('cancellationRate');
  });
});

describe('GET /admin/rides/:id & actions', () => {
  it('returns ride detail with segment seats and integrity checks', async () => {
    fakeFindOne(Ride, sampleRide);
    fakeOrderedFind(RideStop, [{ _id: '1', order: 1, name: 'Matara', lat: 5.95, lng: 80.55, durationMin: 0, type: 'origin' }]);
    fakeOrderedFind(SegmentSeat, [{ segmentId: 'S1', from: 'Matara', to: 'Galle', totalSeats: 4, bookedSeats: 2, freeSeats: 2 }]);
    fakeOrderedFind(Booking, []);

    const res = await request(app).get('/admin/rides/R-5501');
    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe('R-5501');
    expect(res.body.data.segmentSeats).toHaveLength(1);
    expect(res.body.data.integrityIssues).toEqual([]);
  });

  it('requires a written reason when cancelling a ride and refuses Safety role', async () => {
    const forbidden = await request(app).post('/admin/rides/R-5501/cancel').set('x-dev-role', 'safety').send({ reason: 'Test reason' });
    expect(forbidden.status).toBe(403);

    const bad = await request(app).post('/admin/rides/R-5501/cancel').send({ reason: 'no' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('cancels a published ride and updates bookings', async () => {
    fakeFindOne(Ride, sampleRide);
    vi.spyOn(Ride, 'findOneAndUpdate').mockResolvedValue({ ...sampleRide, status: 'cancelled', cancellationReason: 'Safety concern' });
    vi.spyOn(mongoose.connection, 'transaction').mockImplementation(work => work({}));
    fakeOrderedFind(RideStop, []);
    fakeOrderedFind(SegmentSeat, []);
    const bookingChain = fakeOrderedFind(Booking, []);
    bookingChain.session = vi.fn().mockReturnValue(bookingChain);

    const res = await request(app).post('/admin/rides/R-5501/cancel').send({ reason: 'Safety concern reported' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
  });
});
