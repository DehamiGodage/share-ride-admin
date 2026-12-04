/*
  USERS MODULE: ACCOUNT ACTIVITY (P05, "Account activity" timeline)

    GET /admin/users/:id/activity?page=1&limit=25      permission users:view

  Newest first. What it shows today:
    - every admin action on this user, from the audit log: suspended, reactivated, contact
      details viewed (which fields), with the admin's name, role and reason
    - "Account created", from the user record (always the last, oldest item)

  What it can't show yet (lives in other systems): sign-ins, rides, bookings, ratings. Those come
  from the mobile backend and the Rides/Bookings modules and can be added here later.

  PRIVACY:
    - The audit entries' IP address and browser (userAgent) are NOT sent. They are security
      details for the full audit log page (P22, audit_log permission), not for user support.
    - The audit log itself never holds contact data (only field NAMES for reveals), so nothing
      private about the user can appear here either.
*/

import express from 'express';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import AuditLog from '../audit/audit.model.js'; // Member 4's audit log (read only here)
import { loadUser } from './userDetail.routes.js';

const router = express.Router();

const PAGE_SIZES = [25, 50, 100];
const MAX_OFFSET = 10000;

// Same strict paging rules as the users list: plain whole numbers, 25/50/100 per page
function readPaging(query) {
  const whole = (value, name, fallback) => {
    if (value === undefined || value === '') return fallback;
    if (!/^\d{1,6}$/.test(String(value)) || Number(value) < 1) {
      throw httpError(400, 'VALIDATION_ERROR', `${name} must be a whole number of 1 or more`);
    }
    return Number(value);
  };
  const limit = whole(query.limit, 'limit', 25);
  if (!PAGE_SIZES.includes(limit)) throw httpError(400, 'VALIDATION_ERROR', `limit must be one of ${PAGE_SIZES.join(', ')}`);
  const page = whole(query.page, 'page', 1);
  if ((page - 1) * limit > MAX_OFFSET) throw httpError(400, 'VALIDATION_ERROR', 'page is too far. Narrow the list instead.');
  return { page, limit };
}

// Field names as people read them
const FIELD_LABELS = { email: 'email', mobile: 'mobile number', dateOfBirth: 'date of birth' };
const fieldList = (fields) => (fields || []).map((f) => FIELD_LABELS[f] || f).join(', ');
const dateText = (iso) => (iso && iso !== 'permanent' ? iso : null);

/*
  toEvent: turns one audit entry into a timeline item.
  PRIVACY: built field by field, so ip and userAgent are never included.
*/
export function toEvent(a) {
  let label;
  switch (a.action) {
    case 'user.suspend': {
      const until = dateText(a.after?.until);
      label = until ? 'Suspended until a set date' : 'Suspended permanently';
      break;
    }
    case 'user.reactivate':
      label = 'Reactivated';
      break;
    case 'user.reveal_contact':
      label = `Contact details viewed (${fieldList(a.after?.revealed) || 'fields not recorded'})`;
      break;
    default:
      label = a.action; // a new action type nobody has given a label yet
  }
  return {
    id: String(a._id),
    at: a.time,
    source: 'admin',                  // an admin did this
    action: a.action,
    label,
    result: a.result || 'success',
    by: { id: a.adminId, name: a.adminName ?? null, role: a.role ?? null },
    reason: a.reason ?? null,
    // Only the safe, useful details: the suspension end date
    until: a.action === 'user.suspend' ? dateText(a.after?.until) : null,
  };
}

// The "Account created" item, from the user record (no admin involved)
const createdEvent = (user) => ({
  id: `created-${user._id}`,
  at: user.createdAt,
  source: 'account',
  action: 'account.created',
  label: 'Account created in the mobile app',
  result: 'success',
  by: null,
  reason: null,
  until: null,
});

// ------------------------------------------------------------------ GET /admin/users/:id/activity
router.get('/:id/activity', requirePermission('users', 'view'), async (req, res, next) => {
  try {
    const { page, limit } = readPaging(req.query);
    const user = await loadUser(req.params.id, '_id createdAt'); // 404 if the user doesn't exist
    const filter = { targetType: 'user', targetId: String(user._id) };
    const skip = (page - 1) * limit;

    // Audit entries for this user (newest first) and how many there are in total
    const [entries, auditTotal] = await Promise.all([
      AuditLog.find(filter)
        .select('time adminId adminName role action result reason after') // never ip / userAgent
        .sort({ time: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    const data = entries.map(toEvent);
    // "Account created" is the oldest item, so it comes right after the last audit entry.
    // Add it when this page reaches the end of the audit entries and still has room.
    const total = auditTotal + (user.createdAt ? 1 : 0);
    if (user.createdAt && skip + entries.length === auditTotal && data.length < limit) {
      data.push(createdEvent(user));
    }

    res.json({ data, meta: { page, limit, total } });
  } catch (err) {
    next(err);
  }
});

export default router;
