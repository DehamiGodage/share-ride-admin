import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { Ride, RideStop, LocationUpdate } from '../src/modules/rides/rides.model.js';
import { BreakGlassGrant, roundApprox } from '../src/modules/live/live.routes.js';

const activeRides = [
  {
    _id: '6650d1b2c3d4e5f601234571',
    rideCode: 'R-5501',
    driverId: 'USR-1001',
    driverSnapshot: { name: 'Nimal Perera', rating: 4.9 },
    from: 'Matara',
    to: 'Colombo',
    seatsBooked: 2,
    seatsTotal: 4,
    estimatedArrivalAt: new Date('2026-11-20T09:55:00Z'),
    status: 'in_progress',
    modes: ['advance'],
    preference: 'anyone',
    hasSos: false,
    delayed: false,
    linkedReports: [],
    tracking: {
      lastUpdateAt: new Date(Date.now() - 10000),
      lastGapSeconds: 10,
      exactPosition: { lat: 6.12345, lng: 80.34567 },
      nextStop: 'Galle',
    },
  },
  {
    _id: '6650d1b2c3d4e5f601234572',
    rideCode: 'R-5502',
    driverId: 'USR-1004',
    driverSnapshot: { name: 'Kavindi Silva', rating: 4.8 },
    from: 'Colombo',
    to: 'Kandy',
    seatsBooked: 3,
    seatsTotal: 3,
    estimatedArrivalAt: new Date('2026-11-20T10:15:00Z'),
    status: 'in_progress',
    modes: ['instant_join'],
    preference: 'women_only',
    hasSos: true,
    sosId: 'SOS-0042',
    delayed: false,
    linkedReports: [],
    tracking: {
      lastUpdateAt: new Date(Date.now() - 5000),
      lastGapSeconds: 5,
      exactPosition: { lat: 7.12345, lng: 80.14567 },
      nextStop: 'Kegalle',
    },
  },
];

function mockLiveQueries(grants = []) {
  vi.spyOn(Ride, 'find').mockReturnValue({ lean: vi.fn().mockResolvedValue(activeRides) });
  const stopChain = { sort: vi.fn(), lean: vi.fn().mockResolvedValue([]) };
  stopChain.sort.mockReturnValue(stopChain);
  vi.spyOn(RideStop, 'find').mockReturnValue(stopChain);
  vi.spyOn(BreakGlassGrant, 'find').mockReturnValue({ lean: vi.fn().mockResolvedValue(grants) });
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
  vi.spyOn(LocationUpdate, 'aggregate').mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('GET /admin/live/rides', () => {
  it('returns approximate (~1 km) positions by default, exact for active SOS, sorted SOS first', async () => {
    mockLiveQueries();
    const res = await request(app).get('/admin/live/rides');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    // SOS ride comes first with exact coordinates
    expect(res.body.data[0].rideId).toBe('R-5502');
    expect(res.body.data[0].approximate).toBe(false);
    expect(res.body.data[0].position).toEqual({ lat: 7.12345, lng: 80.14567 });
    // Non-SOS ride comes second with rounded ~1 km coordinates
    expect(res.body.data[1].rideId).toBe('R-5501');
    expect(res.body.data[1].approximate).toBe(true);
    expect(res.body.data[1].position).toEqual({
      lat: roundApprox(6.12345),
      lng: roundApprox(80.34567),
    });
  });

  it('uses the newest recorded location for live tracking', async () => {
    mockLiveQueries();
    vi.spyOn(LocationUpdate, 'aggregate').mockResolvedValue([{ _id: activeRides[0]._id, lat: 6.4321, lng: 80.4321, recordedAt: new Date() }]);
    const result = await request(app).get('/admin/live/rides');
    expect(result.body.data.find(ride => ride.rideId === 'R-5501').position).toEqual({ lat: 6.43, lng: 80.43 });
  });

  it('restricts Operations role to counts-only (no coordinates)', async () => {
    mockLiveQueries();
    const res = await request(app).get('/admin/live/rides').set('x-dev-role', 'operations');
    expect(res.status).toBe(200);
    expect(res.body.meta.countsOnly).toBe(true);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.counts.all).toBe(2);
  });

  it('keeps reported rides approximate without SOS or a current grant', async () => {
    mockLiveQueries();
    const reported = { ...activeRides[0], linkedReports: [{ status: 'open' }] };
    vi.spyOn(Ride, 'find').mockReturnValue({ lean: vi.fn().mockResolvedValue([reported]) });
    const result = await request(app).get('/admin/live/rides');
    expect(result.body.data[0].approximate).toBe(true);
    expect(result.body.data[0].position).not.toEqual(reported.tracking.exactPosition);
  });

  it('unlocks exact coordinates when a break-glass grant is active', async () => {
    mockLiveQueries([{ rideCode: 'R-5501', expiresAt: new Date(Date.now() + 600000) }]);
    const res = await request(app).get('/admin/live/rides');
    expect(res.status).toBe(200);
    const r1 = res.body.data.find((x) => x.rideId === 'R-5501');
    expect(r1.approximate).toBe(false);
    expect(r1.breakGlassActive).toBe(true);
    expect(r1.position).toEqual({ lat: 6.12345, lng: 80.34567 });
  });
});

describe('POST /admin/live/:rideId/break-glass', () => {
  it('refuses Operations role (counts only) with 403', async () => {
    const res = await request(app)
      .post('/admin/live/R-5501/break-glass')
      .set('x-dev-role', 'operations')
      .send({ reason: 'Checking delay' });
    expect(res.status).toBe(403);
  });

  it('requires a written reason and creates a 15-minute grant', async () => {
    vi.spyOn(Ride, 'findOne').mockReturnValue({ lean: vi.fn().mockResolvedValue(activeRides[0]) });
    const createSpy = vi.spyOn(BreakGlassGrant, 'create').mockResolvedValue({});

    const bad = await request(app).post('/admin/live/R-5501/break-glass').send({ reason: 'hi' });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .post('/admin/live/R-5501/break-glass')
      .send({ reason: 'Investigating 95s GPS gap on highway' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.approximate).toBe(false);
    expect(ok.body.data.position).toEqual({ lat: 6.12345, lng: 80.34567 });
    expect(createSpy).toHaveBeenCalled();
  });
});
