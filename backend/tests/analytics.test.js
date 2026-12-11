import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { User } from '../src/modules/users/users.model.js';
import { Booking, Ride } from '../src/modules/rides/rides.model.js';
import { suppressSmallGroup } from '../src/modules/analytics/analytics.routes.js';

function mockAnalyticsSources({ users = [], rides = [], bookings = [] } = {}) {
  vi.spyOn(User, 'find').mockReturnValue({ select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(users) }) });
  vi.spyOn(Ride, 'find').mockReturnValue({ lean: vi.fn().mockResolvedValue(rides) });
  vi.spyOn(Booking, 'find').mockReturnValue({ lean: vi.fn().mockResolvedValue(bookings) });
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Analytics privacy & endpoints', () => {
  it('suppresses non-zero groups smaller than 5', () => {
    expect(suppressSmallGroup(0)).toBe(0);
    expect(suppressSmallGroup(4)).toBeNull();
    expect(suppressSmallGroup(5)).toBe(5);
  });

  it('returns overview aggregates for P03 and P21', async () => {
    mockAnalyticsSources({
      users: Array.from({ length: 6 }, (_, i) => ({
        createdAt: new Date(),
        emailVerified: true,
        role: i < 5 ? 'passenger' : 'driver',
      })),
      rides: Array.from({ length: 5 }, () => ({
        from: 'Colombo',
        to: 'Kandy',
        departureAt: new Date(),
        seatsTotal: 4,
        seatsBooked: 2,
        pricePerSeat: 980,
        bookingsCount: 1,
      })),
      bookings: Array.from({ length: 5 }, () => ({
        status: 'completed',
        mode: 'advance',
        farePerSeat: 980,
        fareTotal: 980,
        requestedAt: new Date(),
      })),
    });

    const res = await request(app).get('/admin/analytics/overview').set('x-dev-role', 'analyst');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('growth');
    expect(res.body.data).toHaveProperty('supply');
    expect(res.body.data).toHaveProperty('demand');
    expect(res.body.data).toHaveProperty('marketplace');
  });

  it('returns estimated cost-shared volume on fares tab and supports CSV export', async () => {
    mockAnalyticsSources({
      bookings: [
        { status: 'completed', farePerSeat: 1000, fareTotal: 2000, requestedAt: new Date() },
        { status: 'completed', farePerSeat: 1200, fareTotal: 1200, requestedAt: new Date() },
      ],
    });

    const jsonRes = await request(app).get('/admin/analytics/fares');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.data.kpis[0].label).toContain('Estimate');
    expect(jsonRes.body.data.kpis[0].value).toBe('Rs. 3,200');

    const csvRes = await request(app).get('/admin/analytics/fares?format=csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Estimated cost-shared volume');
  });

  it('rejects unknown analytics tabs with 400 VALIDATION_ERROR', async () => {
    const res = await request(app).get('/admin/analytics/revenue');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
