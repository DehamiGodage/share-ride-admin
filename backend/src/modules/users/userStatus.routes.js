/*
  USERS MODULE: STATUS ROUTES (suspend and reactivate, on P04 and P05)

    POST /admin/users/:id/suspend      body: { reason, version, until?, cancelUpcoming?, notifyUser? }
    POST /admin/users/:id/reactivate   body: { reason, version }

  Both answer with the updated user (same shape as GET /admin/users/:id), including the new
  "version" number the page must send next time.

  Who may do this: users:suspend = Super Admin, Operations and Safety (Analyst: 403).

  Rules (docs/api-contract.yaml):
    - A written reason is required (5 to 500 characters). It goes into the audit log.
    - "version" must be sent back as it was loaded. If someone else changed the user in the
      meantime, the numbers don't match and the answer is 409 CONFLICT, so one admin can't
      silently overwrite another admin's change. The page should then reload the user.
    - "until" is optional. Without it the suspension is permanent. With it, it must be a full
      ISO 8601 date and time WITH a time zone (e.g. 2026-12-14T23:59:59+05:30 or ...Z), a real
      calendar date, in the future and at most 365 days ahead. The suspension then ends by itself.
    - Suspending an already suspended user, or reactivating an active one, is 409 CONFLICT.

  Every change is written to the audit log (user.suspend / user.reactivate) with the reason and
  the status before and after. No personal data goes into the audit entry.

  NOT DONE HERE (other members' areas). The two switches are recorded in the audit entry as
  cancelUpcomingRequested / notifyUserRequested: "Requested" because this module only records
  the admin's request; it does not cancel rides or send anything itself.
    - cancelUpcoming: cancelling the user's upcoming rides and bookings (Rides & Bookings module)
    - notifyUser:     telling the user by notification or email (Notifications module)
    - blocking sign-in: the MOBILE backend must refuse suspended users when they sign in
*/

import express from 'express';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { User, USER_PUBLIC_FIELDS } from './users.model.js';
import { isSuspendedNow } from './users.mapper.js';
import { loadUser, toDetail } from './userDetail.routes.js';

const router = express.Router();

const DAY = 24 * 60 * 60 * 1000;
const MAX_SUSPEND_DAYS = 365; // longer than this: use a permanent suspension instead
const REASON_MIN = 5;
const REASON_MAX = 500;

// ---------------------------------------------------------------- checks on the request body

// The reason: required text, 5 to 500 characters (spaces at the ends removed)
function readReason(body) {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < REASON_MIN) {
    throw httpError(400, 'VALIDATION_ERROR', `A reason of at least ${REASON_MIN} characters is required`);
  }
  if (reason.length > REASON_MAX) {
    throw httpError(400, 'VALIDATION_ERROR', `The reason can be at most ${REASON_MAX} characters`);
  }
  return reason;
}

// The version: required, a whole number of 0 or more (the number the page loaded)
function readVersion(body) {
  const v = body?.version;
  if (!Number.isInteger(v) || v < 0) {
    throw httpError(400, 'VALIDATION_ERROR', 'version is required: send the version number you loaded');
  }
  return v;
}

/*
  A full ISO 8601 date and time with a time zone, and nothing else:
    2026-12-14T23:59:59+05:30   2026-12-14T18:29:59.000Z   2026-12-14T18:30Z
  Refused: "2026-12-14" (no time or zone), "Dec 14 2026", "14/12/2026", "2026-12-14T18:30" (no zone).
  JavaScript's Date would accept many of those and guess (often in the SERVER's time zone), which
  could end a suspension hours early or late. So we check the exact format first.
*/
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

// Is it a real calendar date and time? (Date would quietly turn 30 February into 2 March.)
function isRealDateTime([, y, mo, d, h, mi, sec = '0']) {
  const daysInMonth = new Date(Date.UTC(+y, +mo, 0)).getUTCDate(); // day 0 of next month = last day of this one
  return +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= daysInMonth && +h <= 23 && +mi <= 59 && +sec <= 59;
}

// The end date: optional. Must be a full ISO date-time with a zone, a real date, in the future,
// at most 365 days ahead.
function readUntil(body, now) {
  if (body?.until === undefined || body.until === null || body.until === '') return null; // permanent
  const match = typeof body.until === 'string' ? ISO_DATE_TIME.exec(body.until) : null;
  if (!match || !isRealDateTime(match)) {
    throw httpError(400, 'VALIDATION_ERROR',
      'until must be a full ISO date and time with a time zone, e.g. 2026-12-14T23:59:59+05:30');
  }
  const until = new Date(body.until);
  if (until.getTime() <= now) throw httpError(400, 'VALIDATION_ERROR', 'until must be in the future');
  if (until.getTime() > now + MAX_SUSPEND_DAYS * DAY) {
    throw httpError(400, 'VALIDATION_ERROR', `until can be at most ${MAX_SUSPEND_DAYS} days ahead. For longer, suspend permanently.`);
  }
  return until;
}

// Optional true/false switches. Anything other than true or false is refused.
function readSwitch(body, name) {
  const v = body?.[name];
  if (v === undefined) return false;
  if (typeof v !== 'boolean') throw httpError(400, 'VALIDATION_ERROR', `${name} must be true or false`);
  return v;
}

/*
  Matches the user only if their version is still the one the admin loaded.
  Older users from the mobile app have no version saved, which counts as 0.
  ($in with null also matches a missing field.)
*/
const versionMatch = (version) => (version === 0 ? { version: { $in: [0, null] } } : { version });

/*
  After an update found nothing, work out why, so the admin gets a clear answer:
  the user doesn't exist (404), or someone else changed them first (409).
*/
async function explainFailedUpdate(id) {
  const now = await loadUser(id); // throws 404 if the user is gone
  throw httpError(409, 'CONFLICT', 'This user was changed by someone else. Reload the page and try again.', {
    currentVersion: now.version ?? 0,
  });
}

// ---------------------------------------------------------------- POST /admin/users/:id/suspend
router.post('/:id/suspend', requirePermission('users', 'suspend'), async (req, res, next) => {
  try {
    const now = Date.now();
    // 1. Check the body first, so a bad request never touches the database
    const reason = readReason(req.body);
    const version = readVersion(req.body);
    const until = readUntil(req.body, now);
    const cancelUpcoming = readSwitch(req.body, 'cancelUpcoming');
    const notifyUser = readSwitch(req.body, 'notifyUser');

    // 2. Load the user and refuse if already suspended
    const before = await loadUser(req.params.id);
    if (isSuspendedNow(before, now)) {
      throw httpError(409, 'CONFLICT', 'This user is already suspended. Reactivate them first to change the suspension.');
    }

    /*
      3. Change the user in ONE database step that only succeeds if the version still matches.
         Checking and saving separately would leave a gap where another admin's change could
         slip in between. $inc adds 1 to the version, so the next save needs the new number.
    */
    const after = await User.findOneAndUpdate(
      { _id: before._id, ...versionMatch(version) },
      {
        $set: { status: 'suspended', suspendedUntil: until, suspensionReason: reason },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', projection: USER_PUBLIC_FIELDS, lean: true } // 'after' = answer with the user AFTER the change
    );
    if (!after) await explainFailedUpdate(req.params.id);

    // 4. Audit log: who, which user, why, and what changed. No personal data.
    await auditLog({
      req,
      action: 'user.suspend',
      targetType: 'user',
      targetId: String(after._id),
      reason,
      before: { status: 'active' },
      after: {
        status: 'suspended',
        until: until ? until.toISOString() : 'permanent',
        // Only REQUESTED here; carried out by other modules (see the top of this file)
        cancelUpcomingRequested: cancelUpcoming,
        notifyUserRequested: notifyUser,
      },
    });

    res.json({ data: toDetail(after, now) });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------- POST /admin/users/:id/reactivate
router.post('/:id/reactivate', requirePermission('users', 'suspend'), async (req, res, next) => {
  try {
    const now = Date.now();
    const reason = readReason(req.body);
    const version = readVersion(req.body);

    // Only a user whose status is saved as suspended can be reactivated. This also allows
    // tidying up a temporary suspension that has already ended by itself.
    const before = await loadUser(req.params.id);
    if (before.status !== 'suspended') {
      throw httpError(409, 'CONFLICT', 'This user is not suspended.');
    }

    // Same one-step, version-checked update as suspend. The suspension details are cleared.
    const after = await User.findOneAndUpdate(
      { _id: before._id, status: 'suspended', ...versionMatch(version) },
      {
        $set: { status: 'active', suspendedUntil: null, suspensionReason: null },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', projection: USER_PUBLIC_FIELDS, lean: true }
    );
    if (!after) await explainFailedUpdate(req.params.id);

    await auditLog({
      req,
      action: 'user.reactivate',
      targetType: 'user',
      targetId: String(after._id),
      reason,
      before: {
        status: 'suspended',
        until: before.suspendedUntil ? new Date(before.suspendedUntil).toISOString() : 'permanent',
      },
      after: { status: 'active' },
    });

    res.json({ data: toDetail(after, now) });
  } catch (err) {
    next(err);
  }
});

export default router;