/*
  TESTS FOR THE USERS LIST (GET /admin/users, P04)

  Run with:   npm test

  What these tests prove:
    - Privacy:     email and mobile are masked, and secret fields never reach the browser.
    - Filters:     tabs and filters combine with $and, unknown values are ignored, dates are strict.
    - Search:      names match partly; email and mobile only in full (they are masked on screen).
    - Sorting:     only allowed fields, with _id as a tie-breaker.
    - Paging:      only plain whole numbers, 25/50/100 rows, at most 10,000 rows deep.
    - The route:   paging works, the response has the team's format, and roles are checked.

  These tests do NOT need a real database. Where the route would ask MongoDB for users,
  we replace that call with a fake (a "mock") that returns the data we choose. So the tests
  are fast, work on any computer, and never touch real or test users.
*/

// Vitest is the test tool (npm test runs it).
//   describe = a group of tests, it = one test, expect = check a result,
//   vi = tools for fakes/mocks, beforeEach/afterEach = run before/after every test.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
// supertest sends pretend HTTP requests to our Express app, without starting a real server.
import request from 'supertest';
// The whole backend app (routes, permission checks, error handler)
import app from '../src/app.js';
// The User model, so we can replace its database calls with fakes
import { User, USER_PUBLIC_FIELDS } from '../src/modules/users/users.model.js';
// The helper functions exported from the route file, tested one by one
import {
  activeNowFilter, buildFilter, parsePaging, parseSort, searchFilter, suspendedNowFilter, toListItem,
} from '../src/modules/users/users.routes.js';

// A FAKE user record, as the database COULD return it, INCLUDING secret fields
// (passwordHash, resetOtpHash). The tests check these secrets never reach the response.
// All values are invented; never put real user data in tests.
const record = {
  _id: '6650a1b2c3d4e5f601234567',
  name: 'Nimal Perera',
  email: 'nimal.perera.1@example.com',
  mobile: '+94791000000',
  role: 'driver',
  status: 'active',
  emailVerified: true,
  authProvider: 'local',
  createdAt: new Date('2026-11-01T10:00:00Z'),
  version: 2,
  passwordHash: '$2b$12$secret', // must NEVER appear in a response
  resetOtpHash: 'secret-otp',    // must NEVER appear in a response
};

/*
  fakeFind: replaces the real database query with a fake one.

  The route calls:  User.find(filter).select(...).sort(...).skip(...).limit(...).lean()
  Each step returns the same "chain" object so the next step can be called on it,
  and the last step (.lean()) gives back the rows we chose.
  vi.fn() makes a "spy" function that remembers how it was called, so a test can check,
  for example, that .select() was called with the safe field list.
*/
function fakeFind(rows) {
  const chain = { select: vi.fn(), sort: vi.fn(), skip: vi.fn(), limit: vi.fn(), lean: vi.fn().mockResolvedValue(rows) };
  // select, sort, skip and limit each return the chain itself
  ['select', 'sort', 'skip', 'limit'].forEach((m) => chain[m].mockReturnValue(chain));
  // When the route calls User.find(...), give it our fake chain instead of the database
  vi.spyOn(User, 'find').mockReturnValue(chain);
  // When the route counts users, answer with the number of fake rows
  vi.spyOn(User, 'countDocuments').mockResolvedValue(rows.length);
  return chain;
}

// Before EVERY test: pretend we're in test mode with the development login skip switched on,
// so requests are treated as a signed-in admin. The role can be changed with the x-dev-role header.
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
});

// After EVERY test: remove the fakes and settings, so one test can't affect the next.
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ---------------------------------------------------------------- Privacy
describe('toListItem (older users from the mobile app)', () => {
  it('fills in active and local when status or authProvider are missing', () => {
    const { status, authProvider, ...older } = record; // eslint-disable-line no-unused-vars
    const item = toListItem(older);
    expect(item.status).toBe('active');
    expect(item.authProvider).toBe('local');
  });

  it('shows an ended temporary suspension as active (it ends by itself)', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    const ended = toListItem({ ...record, status: 'suspended', suspendedUntil: new Date('2026-11-30T00:00:00Z') }, now);
    expect(ended.status).toBe('active');
    expect(ended.suspendedUntil).toBeNull();
    const running = toListItem({ ...record, status: 'suspended', suspendedUntil: new Date('2026-12-14T00:00:00Z') }, now);
    expect(running.status).toBe('suspended');
    const permanent = toListItem({ ...record, status: 'suspended', suspendedUntil: null }, now);
    expect(permanent.status).toBe('suspended');
  });

  it('keeps the saved values when they exist', () => {
    const item = toListItem({ ...record, status: 'suspended', authProvider: 'google' });
    expect(item.status).toBe('suspended');
    expect(item.authProvider).toBe('google');
  });
});

describe('toListItem (privacy)', () => {
  it('masks email and mobile and never includes secret fields', () => {
    const item = toListItem(record);
    // Contact details are masked
    expect(item.email).toBe('n***@example.com');
    expect(item.mobile).toBe('+94 79 *** 0000');
    // Secret fields are not in the result at all
    expect(item).not.toHaveProperty('passwordHash');
    expect(item).not.toHaveProperty('resetOtpHash');
    // Extra safety net: the word "secret" (only in the secret values) appears nowhere
    expect(JSON.stringify(item)).not.toContain('secret');
  });
});

// ---------------------------------------------------------------- Filters and sorting
describe('buildFilter', () => {
  // A fixed "today", so the "new" tab gives the same answer whenever the test runs
  const now = Date.parse('2026-11-28T00:00:00Z');

  it('applies tabs', () => {
    expect(buildFilter({ tab: 'suspended' }, now)).toEqual({ $and: [suspendedNowFilter(now)] });
    expect(buildFilter({ tab: 'drivers' }, now)).toEqual({ $and: [{ role: 'driver' }] });
    // "new" = joined on or after 7 days before "today"
    expect(buildFilter({ tab: 'new' }, now).$and[0].createdAt.$gte).toEqual(new Date('2026-11-21T00:00:00Z'));
  });

  it('keeps a filter AND the tab when they ask for the same field (review issue 1)', () => {
    // Before the fix, tab=drivers overwrote role=passenger. Now both must be true.
    expect(buildFilter({ role: 'passenger', tab: 'drivers' }, now)).toEqual({
      $and: [{ role: 'passenger' }, { role: 'driver' }],
    });
    // The "new" tab no longer replaces a custom joined-from date
    const f = buildFilter({ joinedFrom: '2026-11-01', tab: 'new' }, now);
    expect(f.$and).toHaveLength(2);
    // 1 Nov in Sri Lanka starts at 31 Oct 18:30 UTC
    expect(f.$and[0].createdAt.$gte).toEqual(new Date('2026-10-31T18:30:00Z'));
  });

  it('can leave the tab out (used for the tab counts)', () => {
    expect(buildFilter({ role: 'passenger', tab: 'drivers' }, now, { includeTab: false })).toEqual({
      $and: [{ role: 'passenger' }],
    });
  });

  it('"active" also finds older users with no status saved (review: existing users)', () => {
    expect(buildFilter({ status: 'active' }, now)).toEqual({ $and: [activeNowFilter(now)] });
    expect(activeNowFilter(now).$or).toContainEqual({ status: { $ne: 'suspended' } });
    expect(buildFilter({ status: 'suspended' }, now)).toEqual({ $and: [suspendedNowFilter(now)] });
  });

  it('treats a temporary suspension that has ended as active', () => {
    // Suspended = no end date, or an end date still ahead
    expect(suspendedNowFilter(now)).toEqual({
      status: 'suspended',
      $or: [{ suspendedUntil: null }, { suspendedUntil: { $gt: new Date(now) } }],
    });
    // Active = not suspended, or the end date has passed
    expect(activeNowFilter(now).$or).toContainEqual({ suspendedUntil: { $lte: new Date(now) } });
  });

  it('ignores unknown filter values', () => {
    // None of these values are allowed, so the filter stays empty (no surprise database commands)
    expect(buildFilter({ role: 'admin', status: 'deleted', gender: 'x', tab: 'weird' }, now)).toEqual({});
  });

  it('includes the whole "joined to" day, in Sri Lanka time (review)', () => {
    const f = buildFilter({ joinedTo: '2026-11-28' }, now);
    // End of 28 Nov in Sri Lanka = 23:59:59.999 +05:30 = 18:29:59.999 UTC
    expect(f.$and[0].createdAt.$lte).toEqual(new Date('2026-11-28T23:59:59.999+05:30'));
    expect(f.$and[0].createdAt.$lte).toEqual(new Date('2026-11-28T18:29:59.999Z'));
  });

  it('uses Sri Lanka days, so early-morning joiners count on the right day (review)', () => {
    const f = buildFilter({ joinedFrom: '2026-11-01', joinedTo: '2026-11-01' }, now);
    const [from, to] = f.$and.map((p) => p.createdAt);
    const inRange = (iso) => new Date(iso) >= from.$gte && new Date(iso) <= to.$lte;
    // 02:00 on 1 Nov in Sri Lanka (still 31 Oct in UTC) belongs to 1 Nov
    expect(inRange('2026-11-01T02:00:00+05:30')).toBe(true);
    // 23:30 on 1 Nov in Sri Lanka belongs to 1 Nov
    expect(inRange('2026-11-01T23:30:00+05:30')).toBe(true);
    // 23:30 on 31 Oct and 00:10 on 2 Nov (Sri Lanka) do not
    expect(inRange('2026-10-31T23:30:00+05:30')).toBe(false);
    expect(inRange('2026-11-02T00:10:00+05:30')).toBe(false);
  });

  it('rejects dates that are not strict YYYY-MM-DD or not real days (review issue 3)', () => {
    for (const bad of ['yesterday', '2026-1-5', '28/11/2026', '2026-02-30', '2026-13-01']) {
      expect(() => buildFilter({ joinedFrom: bad }, now)).toThrow(/YYYY-MM-DD/);
    }
  });

  it('rejects a "from" date after the "to" date (review issue 3)', () => {
    expect(() => buildFilter({ joinedFrom: '2026-11-29', joinedTo: '2026-11-01' }, now)).toThrow(/on or before/);
  });
});

describe('searchFilter (privacy, review issue 5)', () => {
  it('searches part of the name, with special characters made harmless', () => {
    expect(searchFilter('pere')).toEqual({ name: { $regex: 'pere', $options: 'i' } });
    expect(searchFilter('a.*').name.$regex).toBe('a\\.\\*');
  });

  it('matches email only in full, never partly', () => {
    expect(searchFilter('Nimal.Perera.1@Example.com')).toEqual({ email: 'nimal.perera.1@example.com' });
  });

  it('matches mobile only in full, accepting the usual ways of typing it', () => {
    for (const typed of ['0771234567', '771234567', '94771234567', '+94 77 123 4567']) {
      expect(searchFilter(typed)).toEqual({ mobile: '+94771234567' });
    }
  });

  it('does not search mobiles by a few digits (they are treated as a name search)', () => {
    expect(searchFilter('+9477')).toEqual({ name: { $regex: '\\+9477', $options: 'i' } });
  });

  it('returns nothing for an empty search', () => {
    expect(searchFilter('   ')).toBeNull();
    expect(searchFilter(undefined)).toBeNull();
  });
});

describe('parseSort (review issue 2)', () => {
  it('sorts on allowed fields with _id as a tie-breaker', () => {
    expect(parseSort('name:asc')).toEqual({ name: 1, _id: 1 });
    expect(parseSort('joinedAt:desc')).toEqual({ createdAt: -1, _id: -1 });
  });

  it('refuses secret fields and built-in object names', () => {
    for (const bad of ['passwordHash:asc', 'constructor:asc', 'toString:asc', '__proto__:asc', undefined]) {
      expect(parseSort(bad)).toEqual({ createdAt: -1, _id: -1 });
    }
  });
});

describe('parsePaging (review issue 4)', () => {
  it('uses page 1 and 25 rows when nothing is given', () => {
    expect(parsePaging({})).toEqual({ page: 1, limit: 25 });
  });

  it('accepts plain whole numbers', () => {
    expect(parsePaging({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50 });
  });

  it('refuses malformed numbers instead of guessing', () => {
    for (const page of ['2abc', '-1', '0', '1.5', '1e3', 'abc']) {
      expect(() => parsePaging({ page })).toThrow(/whole number/);
    }
  });

  it('refuses page sizes other than 25, 50 and 100', () => {
    expect(() => parsePaging({ limit: '9999' })).toThrow(/25, 50, 100/);
  });

  it('refuses paging past 10,000 rows', () => {
    expect(parsePaging({ page: '400', limit: '25' })).toEqual({ page: 400, limit: 25 });
    expect(() => parsePaging({ page: '401', limit: '25' })).toThrow(/at most 400/);
  });
});

// ---------------------------------------------------------------- The route itself
describe('GET /admin/users', () => {
  it('returns masked users with paging meta and tab counts', async () => {
    const chain = fakeFind([record]);
    // Ask for page 2 with 50 rows per page
    const res = await request(app).get('/admin/users?limit=50&page=2');

    expect(res.status).toBe(200);
    // The query asked the database for the safe field list only
    expect(chain.select).toHaveBeenCalledWith(USER_PUBLIC_FIELDS);
    // Page 2 with 50 per page skips the first 50 users
    expect(chain.skip).toHaveBeenCalledWith(50);
    // The user came back masked, with roles as a list
    expect(res.body.data[0]).toMatchObject({ name: 'Nimal Perera', email: 'n***@example.com', roles: ['driver'] });
    // Even though the fake record HAD a passwordHash, the response doesn't
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    // Paging info in the team's format
    expect(res.body.meta).toMatchObject({ page: 2, limit: 50, total: 1 });
    // One count per tab, in this order
    expect(Object.keys(res.body.meta.counts)).toEqual(['all', 'passengers', 'drivers', 'suspended', 'new']);
  });

  it('returns 400 for an unsupported limit or a malformed page', async () => {
    fakeFind([]);
    // Someone asks for 9999 rows, or page "2abc": refused clearly instead of guessed
    for (const url of ['/admin/users?limit=9999', '/admin/users?page=2abc']) {
      const res = await request(app).get(url);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('counts tabs with the same $and logic as the rows (review issue 1)', async () => {
    fakeFind([]);
    await request(app).get('/admin/users?role=passenger&tab=drivers');
    // First count = total for the list, then one count per tab
    const calls = User.countDocuments.mock.calls.map((c) => c[0]);
    expect(calls[0]).toEqual({ $and: [{ role: 'passenger' }, { role: 'driver' }] });
    // "drivers" tab count: the passenger filter AND the drivers tab, never overwritten
    expect(calls).toContainEqual({ $and: [{ $and: [{ role: 'passenger' }] }, { role: 'driver' }] });
  });

  it('returns 400 for a bad date', async () => {
    fakeFind([]);
    const res = await request(app).get('/admin/users?joinedFrom=notadate');
    // 400 = the request was wrong, in the team's standard error format
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses the Analyst role (no access to users)', async () => {
    // x-dev-role switches the pretend admin's role (development/test only)
    const res = await request(app).get('/admin/users').set('x-dev-role', 'analyst');
    // 403 = signed in, but this role is not allowed
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('allows the Safety role to view', async () => {
    fakeFind([]);
    const res = await request(app).get('/admin/users').set('x-dev-role', 'safety');
    expect(res.status).toBe(200);
  });
});