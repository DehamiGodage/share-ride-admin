/*
  USERS MODULE: ROUTES (P04 Users list)

  This file answers the request the P04 page sends:   GET /admin/users

  The flow for one request:
    1. requirePermission checks the admin's role may view users (Analyst is refused with 403).
    2. buildFilter turns the URL's query string (?tab=...&q=...) into a MongoDB filter.
    3. MongoDB returns one page of users, loading ONLY the safe fields.
    4. toListItem turns each record into a safe object, masking email and mobile.
    5. The response is sent in the team's format: { data: [...], meta: {...} }.

  Example URLs:
    /admin/users                         first 25 users, newest first
    /admin/users?tab=suspended           only suspended users
    /admin/users?q=perera&page=2         names containing "perera", second page
    /admin/users?q=0771234567            the user with exactly this mobile (full number only)
    /admin/users?sort=name:asc&limit=50  sorted A to Z, 50 per page
*/

// Express builds the web server; Router lets this file define its own group of routes.
import express from 'express';
// Team helpers from core/ (shared by every module)
import { requirePermission } from '../../core/permissions.js'; // role check
import { httpError } from '../../core/httpError.js';            // standard error format
// Our own model: User is the "users" collection, USER_PUBLIC_FIELDS is the safe field list
import { User, USER_PUBLIC_FIELDS } from './users.model.js';
// Turns a database record into the safe, masked object sent to the browser (shared with P05)
import { toListItem } from './users.mapper.js';
// P05 detail routes (/:id, /:id/reveal, /:id/notes) live in their own file to keep this one short
import userDetailRoutes from './userDetail.routes.js';
// Suspend and reactivate (/:id/suspend, /:id/reactivate)
import userStatusRoutes from './userStatus.routes.js';
// Account activity timeline (/:id/activity)
import userActivityRoutes from './userActivity.routes.js';

// A mini router for this module. modules/index.js mounts it at /admin/users,
// so router.get('/') below means GET /admin/users.
const router = express.Router();

// One day in milliseconds (24 h x 60 min x 60 s x 1000 ms). Used for the "new" tab.
const DAY = 24 * 60 * 60 * 1000;

// The tabs on top of the P04 page. Their counts are returned in meta.counts.
const TABS = ['all', 'passengers', 'drivers', 'suspended', 'new'];

// SECURITY: only these fields may be sorted on, so nobody can sort (and so guess values)
// by a hidden field like passwordHash.
// Left side = name the frontend sends, right side = real database field.
// "joinedAt" is the name the frontend uses for createdAt.
const SORTABLE = { name: 'name', joinedAt: 'createdAt', createdAt: 'createdAt', status: 'status' };

// Paging limits. Rows per page must be one of these.
const PAGE_SIZES = [25, 50, 100];
// The furthest an admin can page into one result (10,000 rows). Skipping huge numbers of rows
// is slow for MongoDB, and nobody pages that far: they search or filter instead.
const MAX_OFFSET = 10000;

// SECURITY: search text is turned into a regular expression (a text pattern) below.
// Characters like . * + ? have special meaning in patterns, so we put a \ in front of each
// to make them match literally. Without this, a search like ".*" would match everything,
// and very complex patterns could slow down the database.
// Also exported from here, so existing code and tests can keep importing it from this file
export { toListItem };

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/*
  Suspended NOW = status 'suspended' AND (no end date OR the end date is still ahead).
  A temporary suspension whose end date has passed counts as active again.
  Same rule as isSuspendedNow in users.mapper.js, written as MongoDB filters.
    $or  = "at least one of these"      $gt = "after"      $lte = "on or before"
    { suspendedUntil: null } also matches users where the field is missing.
*/
export function suspendedNowFilter(now = Date.now()) {
  return { status: 'suspended', $or: [{ suspendedUntil: null }, { suspendedUntil: { $gt: new Date(now) } }] };
}
export function activeNowFilter(now = Date.now()) {
  return { $or: [{ status: { $ne: 'suspended' } }, { suspendedUntil: { $lte: new Date(now) } }] };
}

/*
  tabFilter: the extra filter for each tab.
  Example: tab 'drivers' -> { role: 'driver' } (MongoDB: "where role is driver")
  "now" is passed in (instead of reading the clock here) so tests can use a fixed date.
*/
export function tabFilter(tab, now = Date.now()) {
  switch (tab) {
    case 'passengers': return { role: 'passenger' };
    case 'drivers': return { role: 'driver' };
    case 'suspended': return suspendedNowFilter(now);
    // $gte = "greater than or equal": joined in the last 7 days
    case 'new': return { createdAt: { $gte: new Date(now - 7 * DAY) } };
    default: return {}; // 'all' or anything unknown: no extra filter
  }
}

// Sri Lanka is UTC+05:30 all year (no daylight saving), so a Sri Lanka day starts at 18:30 UTC
// on the day before. Example: 1 Nov in Sri Lanka = 31 Oct 18:30 UTC to 1 Nov 18:29:59.999 UTC.
const COLOMBO_OFFSET = (5 * 60 + 30) * 60 * 1000;

/*
  parseDate: checks a date from the URL and turns it into the START of that day in Sri Lanka.
  It must be exactly YYYY-MM-DD AND a real calendar day. "2026-02-30" is refused: JavaScript
  would quietly turn it into 2 March, so we build the date and check the day didn't change.
  Returns null when the value is empty, and throws a 400 error when it is wrong.

  Why Sri Lanka days: admins pick dates on a Sri Lanka calendar. With UTC days, a user who joined
  at 2 a.m. on 1 Nov (Sri Lanka) would count as 31 Oct, and wouldn't appear for "from 1 Nov".
*/
function parseDate(value, name) {
  if (value === undefined || value === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const utcMidnight = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!utcMidnight || utcMidnight.getUTCDate() !== +match[3] || utcMidnight.getUTCMonth() !== +match[2] - 1) {
    throw httpError(400, 'VALIDATION_ERROR', `${name} must be a real date in the form YYYY-MM-DD`);
  }
  return new Date(utcMidnight.getTime() - COLOMBO_OFFSET); // 00:00 in Sri Lanka
}

/*
  normaliseMobile: turns the ways people type a Sri Lankan mobile into the stored form +947XXXXXXXX.
    0771234567, 771234567, 94771234567, +94 77 123 4567  ->  +94771234567
  Returns null if it isn't a mobile number.
*/
function normaliseMobile(text) {
  let digits = text.replace(/[\s\-()+]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 10 && digits.startsWith('0')) digits = '94' + digits.slice(1);
  else if (digits.length === 9) digits = '94' + digits;
  return /^94\d{9}$/.test(digits) ? '+' + digits : null;
}

/*
  searchFilter: what the search box looks for.

  PRIVACY: email and mobile are masked on screen, so search must not let an admin uncover them
  bit by bit (for example typing "+9477" then "+94771" and watching which users stay).
  So:
    - something with "@"           -> must be the FULL email (exact match, any upper/lower case)
    - something that is a mobile   -> must be the FULL number (exact match after normalising)
    - anything else                -> part of the NAME ("pere" finds "Nimal Perera")
  Looking up a user by their full email or number (e.g. from a complaint) still works.
*/
export function searchFilter(raw) {
  const q = typeof raw === 'string' ? raw.trim().slice(0, 100) : '';
  if (!q) return null;
  if (q.includes('@')) return { email: q.toLowerCase() };
  const mobile = normaliseMobile(q);
  if (mobile) return { mobile };
  // $regex = "contains this text", $options 'i' = ignore upper/lower case
  return { name: { $regex: escapeRegex(q), $options: 'i' } };
}

/*
  buildFilter: turns the URL's query string into a MongoDB filter object.

  Every part (role, status, dates, search, tab) is its own small condition, and they are joined
  with $and = "ALL of these must be true". So no condition can overwrite another:
    ?role=passenger&tab=drivers        -> passenger AND driver   -> nobody (correct)
    ?joinedFrom=2026-11-01&tab=new     -> joined since 1 Nov AND in the last 7 days

  "includeTab: false" leaves the tab out. The tab counts use it (each count adds its own tab).

  SECURITY: every value is checked against a fixed list of allowed values. Unknown or empty
  values are ignored, so nobody can send their own MongoDB commands through the URL.
*/
export function buildFilter(query, now = Date.now(), { includeTab = true } = {}) {
  const parts = [];

  // Simple filters: only accepted when the value is one we expect
  if (query.role === 'driver' || query.role === 'passenger') parts.push({ role: query.role });
  // "Active" means NOT suspended right now: older users with no status saved, and users whose
  // temporary suspension has ended, are active too. ($ne = "not equal")
  if (query.status === 'active') parts.push(activeNowFilter(now));
  if (query.status === 'suspended') parts.push(suspendedNowFilter(now));
  if (['male', 'female', 'prefer_not_to_say'].includes(query.gender)) parts.push({ gender: query.gender });

  // Join date range from the date pickers. Both checked strictly (see parseDate).
  const from = parseDate(query.joinedFrom, 'joinedFrom');
  const to = parseDate(query.joinedTo, 'joinedTo');
  if (from && to && from > to) {
    throw httpError(400, 'VALIDATION_ERROR', 'joinedFrom must be on or before joinedTo');
  }
  if (from) parts.push({ createdAt: { $gte: from } }); // $gte = on or after
  // "to = 2026-11-28" should include users who joined any time ON the 28th (Sri Lanka time),
  // so use the end of that Sri Lanka day: 23:59:59.999 +05:30
  if (to) parts.push({ createdAt: { $lte: new Date(to.getTime() + DAY - 1) } }); // $lte = on or before

  // Search box (see searchFilter for the privacy rules)
  const search = searchFilter(query.q);
  if (search) parts.push(search);

  // The tab's condition, joined like all the others
  if (includeTab) {
    const tab = tabFilter(query.tab, now);
    if (Object.keys(tab).length) parts.push(tab);
  }

  // No conditions = all users. Otherwise ALL conditions must be true.
  return parts.length ? { $and: parts } : {};
}

/*
  parseSort: turns "name:asc" into MongoDB's sort format { name: 1, _id: 1 }.
  1 = ascending (A to Z, oldest first), -1 = descending (Z to A, newest first).

  SECURITY: Object.hasOwn checks the field is really in SORTABLE. A plain SORTABLE[field] would
  also "find" built-in names every object has, like "constructor" or "toString".

  _id is added as a tie-breaker: when several users have the same name or join time, they always
  come back in the same order, so a user can't appear on two pages or be skipped between pages.
*/
export function parseSort(sort) {
  const [field, dir] = String(sort || '').split(':'); // "name:asc" -> ['name', 'asc']
  if (!Object.hasOwn(SORTABLE, field)) return { createdAt: -1, _id: -1 }; // default: newest first
  const order = dir === 'asc' ? 1 : -1;
  return { [SORTABLE[field]]: order, _id: order };
}

/*
  parsePaging: checks ?page and ?limit.
  Only plain whole numbers are accepted, so "2abc", "-1", "1.5" or "1e3" get a 400 error instead
  of being guessed. limit must be 25, 50 or 100. page can't go past MAX_OFFSET rows.
*/
export function parsePaging(query) {
  const whole = (value, name, fallback) => {
    if (value === undefined || value === '') return fallback;
    if (!/^\d{1,6}$/.test(String(value)) || Number(value) < 1) {
      throw httpError(400, 'VALIDATION_ERROR', `${name} must be a whole number of 1 or more`);
    }
    return Number(value);
  };

  const limit = whole(query.limit, 'limit', 25);
  if (!PAGE_SIZES.includes(limit)) {
    throw httpError(400, 'VALIDATION_ERROR', `limit must be one of ${PAGE_SIZES.join(', ')}`);
  }
  const page = whole(query.page, 'page', 1);
  const maxPage = Math.floor(MAX_OFFSET / limit);
  if (page > maxPage) {
    throw httpError(400, 'VALIDATION_ERROR', `page can be at most ${maxPage} with ${limit} rows per page. Use search or filters to narrow the list.`);
  }
  return { page, limit };
}

/*
  GET /admin/users   (P04, contract: docs/api-contract.yaml)

  requirePermission('users', 'view') runs first. If the admin's role may not view users,
  it answers 403 FORBIDDEN and this function never runs.
  "async" lets us use "await" to wait for the database.
*/
router.get('/', requirePermission('users', 'view'), async (req, res, next) => {
  try {
    // Paging: checked strictly (see parsePaging). Bad values answer 400 VALIDATION_ERROR.
    const { page, limit } = parsePaging(req.query);
    // Read the clock once, so every part of this request uses the same "now".
    const now = Date.now();
    // The filter for the rows on this page (search + filters + current tab)
    const filter = buildFilter(req.query, now);

    // Tab counts: the numbers shown on each tab, e.g. "Suspended 4".
    // Same search and filters as the list, WITHOUT the current tab, joined with each tab's own
    // condition using $and (the same way as the list, so counts and rows always agree).
    const base = buildFilter(req.query, now, { includeTab: false });
    const countFor = (tab) => {
      const parts = [base, tabFilter(tab, now)].filter((p) => Object.keys(p).length);
      return User.countDocuments(parts.length ? { $and: parts } : {});
    };

    // Promise.all runs all the database queries at the same time (faster than one by one)
    // and waits until every one has finished.
    const [rows, total, ...tabCounts] = await Promise.all([
      // 1. The rows for this page
      User.find(filter)
        .select(USER_PUBLIC_FIELDS)       // PRIVACY: load only the safe list of fields
        .sort(parseSort(req.query.sort))  // order
        .skip((page - 1) * limit)         // skip earlier pages (page 2 with limit 25 skips 25)
        .limit(limit)                     // take one page
        .lean(),                          // plain objects (faster; we only read them)
      // 2. How many users match in total (for "26-50 of 120" and the Next button)
      User.countDocuments(filter),
      // 3. One count per tab (5 numbers)
      ...TABS.map(countFor),
    ]);

    // Send the answer in the team's list format: { data: [...], meta: {...} }
    res.json({
      data: rows.map((u) => toListItem(u, now)), // every record made safe and masked
      meta: {
        page,
        limit,
        total,
        updatedAt: new Date(now).toISOString(), // shown as "Updated at ..." on the page
        // Pair each tab name with its count: { all: 40, passengers: 26, drivers: 14, ... }
        counts: Object.fromEntries(TABS.map((t, i) => [t, tabCounts[i]])),
      },
    });
  } catch (err) {
    // Any error (bad date, database problem) goes to the error handler in app.js,
    // which sends it in the team's standard format: { error: { code, message } }
    next(err);
  }
});

// P05: /:id, /:id/reveal, /:id/notes. Added AFTER the list route, so GET / is still the list.
router.use(userDetailRoutes);
// Suspend and reactivate
router.use(userStatusRoutes);
// Account activity timeline
router.use(userActivityRoutes);

// Lets modules/index.js import this router and mount it at /admin/users
export default router;