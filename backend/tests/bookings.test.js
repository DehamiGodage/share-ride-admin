import mongoose from 'mongoose';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { Booking, Ride, SegmentSeat } from '../src/modules/rides/rides.model.js';
import { bookingExpiry } from '../src/modules/rides/bookingExpiry.js';
import { buildBookingFilter, toBookingListItem } from '../src/modules/rides/bookings.routes.js';

const sampleBooking = {
  _id: '6650c1b2c3d4e5f601234569',
  bookingCode: 'BK-4101',
  rideId: '6650b1b2c3d4e5f601234561',
  rideCode: 'R-5501',
  route: 'Matara → Colombo',
  passengerId: 'USR-2001',
  passengerName: 'Nethmi Jayasinghe',
  driverId: 'USR-1001',
  driverName: 'Nimal Perera',
  pickup: 'Galle',
  dropoff: 'Colombo',
  segments: ['Galle → Kalutara', 'Kalutara → Colombo'],
  seats: 1,
  farePerSeat: 910,
  fareTotal: 910,
  fareCalculation: { pricePerSeat: 1250, passengerDistanceKm: 116, totalDistanceKm: 160, roundedFarePerSeat: 910 },
  mode: 'instant_join',
  status: 'requested',
  requestedAt: new Date('2026-11-20T06:50:00Z'),
  expiresAt: new Date('2026-11-20T06:52:00Z'),
  driverResponseSeconds: null,
  cancelledBy: null,
  timeline: [{ id: 't1', title: 'Booking requested', by: 'Nethmi Jayasinghe', at: new Date('2026-11-20T06:50:00Z') }],
  notificationsSent: [],
};

function fakeBookingList(rows) {
  const chain = { sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn().mockResolvedValue(rows) };
  ['sort', 'skip', 'limit'].forEach((m) => chain[m].mockReturnValue(chain));
  vi.spyOn(Booking, 'find').mockReturnValue(chain);
  vi.spyOn(Booking, 'countDocuments').mockResolvedValue(rows.length);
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

describe('Bookings helpers', () => {
  it('anonymises passenger and driver names for Analyst', () => {
    const item = toBookingListItem(sampleBooking, true);
    expect(item.passenger.name).toBe('Passenger USR-2001');
    expect(item.driver.name).toBe('Driver USR-1001');
  });

  it('limits Instant Join requests to two minutes even for older records', () => {
    const requestedAt = new Date('2026-11-20T06:50:00Z');
    expect(bookingExpiry({ mode: 'instant_join', requestedAt, expiresAt: null })).toEqual(new Date('2026-11-20T06:52:00Z'));
    expect(bookingExpiry({ mode: 'instant_join', requestedAt, expiresAt: new Date('2026-11-20T07:00:00Z') })).toEqual(new Date('2026-11-20T06:52:00Z'));
  });

  it('builds expiringWithinMinutes filter', () => {
    const f = buildBookingFilter({ mode: 'instant_join', expiringWithinMinutes: '30' });
    expect(f.$and).toHaveLength(2);
    expect(f.$and[1].status).toBe('requested');
  });
});

describe('GET /admin/bookings', () => {
  it('returns paged bookings and counts', async () => {
    fakeBookingList([sampleBooking]);
    const res = await request(app).get('/admin/bookings');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ id: 'BK-4101', rideId: 'R-5501', mode: 'instant_join' });
    expect(res.body.meta.counts).toHaveProperty('requested');
  });
});

describe('POST /admin/bookings/:id/force-cancel', () => {
  it('refuses completed bookings with 409 CONFLICT', async () => {
    vi.spyOn(Booking, 'findOne').mockReturnValue({
      lean: vi.fn().mockResolvedValue({ ...sampleBooking, status: 'completed' }),
    });
    const res = await request(app).post('/admin/bookings/BK-4101/force-cancel').send({ reason: 'Admin intervention' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('force cancels an accepted booking and releases seats', async () => {
    vi.spyOn(Booking, 'findOne').mockReturnValue({
      lean: vi.fn().mockResolvedValue({ ...sampleBooking, status: 'accepted' }),
    });
    vi.spyOn(Booking, 'findOneAndUpdate').mockResolvedValue({
      ...sampleBooking,
      status: 'cancelled',
      cancelledBy: 'admin',
      cancellationReason: 'Safety hold',
    });
    vi.spyOn(mongoose.connection, 'transaction').mockImplementation(work => work({}));
    vi.spyOn(SegmentSeat, 'find').mockReturnValue({ session: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(sampleBooking.segments.map((segmentId, i) => ({ _id: String(i), segmentId, bookedSeats: 2 }))) }) });
    const rideUpdate = vi.spyOn(Ride, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    const segUpdate = vi.spyOn(SegmentSeat, 'updateMany').mockResolvedValue({ modifiedCount: 2 });

    const res = await request(app).post('/admin/bookings/BK-4101/force-cancel').send({ reason: 'Safety hold' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
    expect(res.body.data.cancelledBy).toBe('admin');
    expect(rideUpdate).toHaveBeenCalledWith({ _id: sampleBooking.rideId }, { $set: { seatsBooked: 1 }, $inc: { version: 1 } }, expect.anything());
    expect(segUpdate).toHaveBeenCalledWith(expect.objectContaining({ _id: { $in: ['0', '1'] } }), expect.anything(), expect.anything());
  });
});
