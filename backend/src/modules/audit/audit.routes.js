/*
  AUDIT LOG API (P22)

    GET  /admin/audit            list, newest first, with filters and paging
    GET  /admin/audit/filters    the values for the filter drop-downs (actions, target types, admins)
    GET  /admin/audit/:id        one entry
    POST /admin/audit/export     CSV of the filtered entries. Super Admin only. The export itself is logged.

  Operations and Safety see only their own actions (req.access.scope === 'own'). The log is read-only here:
  there is no route that changes or deletes an entry (the model refuses it too).

  Filters (query string for the list, JSON body for the export):
    adminId, action ("user.suspend" or a group like "user.*"), targetType, targetId, result (success|failure),
    from, to (ISO date-times; the page sends Sri Lanka day boundaries, +05:30)
*/
import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { AUDIT_ACTIONS } from '../../core/auditActions.js';
import AuditLog from './audit.model.js';

const router = express.Router();

const EXPORT_MAX_ROWS = 10000;

function toItem(d) {
  return {
    id: String(d._id),
    time: d.time,
    adminId: d.adminId,
    adminName: d.adminName,
    role: d.role,
    action: d.action,
    targetType: d.targetType,
    targetId: d.targetId,
    result: d.result,
    ip: d.ip,
    reason: d.reason ?? null,
    before: d.before ?? null,
    after: d.after ?? null,
  };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A filter value must be plain text. An object or array here (for example { "$ne": "" } in the export body)
// could change the meaning of the database query, so it is refused.
function text(value, name) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw httpError(400, 'VALIDATION_ERROR', `${name} must be text`);
  const t = value.trim();
  if (t.length > 200) throw httpError(400, 'VALIDATION_ERROR', `${name} is too long`);
  return t || undefined;
}

// Builds the database filter from the query string (list) or the body (export).
function buildFilter(req, src = {}) {
  const filter = {};

  const adminId = text(src.adminId, 'adminId');
  if (req.access.scope === 'own') filter.adminId = req.user.id; // never trust the request for this
  else if (adminId) filter.adminId = adminId;

  const action = text(src.action, 'action');
  if (action) {
    // "user.*" matches every action that starts with "user."
    filter.action = action.endsWith('.*') ? { $regex: `^${escapeRegex(action.slice(0, -1))}` } : action;
  }
  const targetType = text(src.targetType, 'targetType');
  if (targetType) filter.targetType = targetType;
  const targetId = text(src.targetId, 'targetId');
  if (targetId) filter.targetId = targetId;

  const result = text(src.result, 'result');
  if (result) {
    if (result !== 'success' && result !== 'failure') throw httpError(400, 'VALIDATION_ERROR', 'result must be success or failure');
    filter.result = result;
  }

  const fromText = text(src.from, 'from');
  const toText = text(src.to, 'to');
  const from = fromText ? new Date(fromText) : null;
  const to = toText ? new Date(toText) : null;
  if ((from && isNaN(from)) || (to && isNaN(to))) throw httpError(400, 'VALIDATION_ERROR', 'from and to must be valid dates');
  if (from && to && from > to) throw httpError(400, 'VALIDATION_ERROR', 'from must be before to');
  if (from || to) filter.time = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  return filter;
}

// GET /admin/audit   (contract: docs/api-contract.yaml, P22)
router.get('/', requirePermission('audit_log', 'view'), async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = [25, 50, 100].includes(parseInt(req.query.limit, 10)) ? parseInt(req.query.limit, 10) : 25;
    const filter = buildFilter(req, req.query);

    const [rows, total] = await Promise.all([
      AuditLog.find(filter).sort({ time: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({ data: rows.map(toItem), meta: { page, limit, total, updatedAt: new Date().toISOString() } });
  } catch (err) {
    next(err);
  }
});

// GET /admin/audit/filters: what to offer in the filter drop-downs.
// Must be declared before "/:id", or "filters" would be read as an entry id.
router.get('/filters', requirePermission('audit_log', 'view'), async (req, res, next) => {
  try {
    const scope = req.access.scope === 'own' ? { adminId: req.user.id } : {};
    const [targetTypes, admins] = await Promise.all([
      AuditLog.distinct('targetType', scope),
      // Real admins only (they have a name). Failed sign-ins by strangers carry the email they tried, not a name.
      AuditLog.aggregate([
        { $match: { ...scope, adminName: { $type: 'string' } } },
        { $sort: { time: -1 } },
        { $group: { _id: '$adminId', name: { $first: '$adminName' }, role: { $first: '$role' } } },
        { $sort: { name: 1 } },
        { $limit: 500 },
      ]),
    ]);
    res.json({
      data: {
        actions: AUDIT_ACTIONS,
        targetTypes: (targetTypes || []).filter(Boolean).sort(),
        admins: (admins || []).map((a) => ({ id: a._id, name: a.name, role: a.role })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// ---------- CSV export ----------

const COLUMNS = [
  ['Time (UTC)', (d) => (d.time ? new Date(d.time).toISOString() : '')],
  ['Admin ID', (d) => d.adminId],
  ['Admin name', (d) => d.adminName],
  ['Role', (d) => d.role],
  ['Action', (d) => d.action],
  ['Target type', (d) => d.targetType],
  ['Target ID', (d) => d.targetId],
  ['Result', (d) => d.result],
  ['IP address', (d) => d.ip],
  ['Reason', (d) => d.reason],
  ['Before', (d) => d.before],
  ['After', (d) => d.after],
];

// One CSV cell. Two protections:
//   quotes:    cells with a comma, quote or line break are wrapped in "..." (quotes doubled)
//   formulas:  a cell that starts with = + - @ (or a tab or return) would run as a formula when opened in
//              Excel, and an admin's reason text is free typing. A leading ' makes it plain text.
function csvCell(value) {
  let s = value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows) {
  const lines = [COLUMNS.map(([h]) => csvCell(h)).join(',')];
  for (const d of rows) lines.push(COLUMNS.map(([, get]) => csvCell(get(d))).join(','));
  return `﻿${lines.join('\r\n')}\r\n`; // the BOM makes Excel read the file as UTF-8
}

const exportLimiter = rateLimit({
  windowMs: 10 * 60000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `audit-export:${req.user?.id || 'unknown'}`,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'Too many exports. Try again in a few minutes.')),
});

// POST /admin/audit/export   body: the same filters as the list
// Returns { data: { filename, rowCount, truncated, csv } }. A POST because it has a side effect (it is logged),
// and a JSON answer so the page can use its normal signed-in API client and save the text as a file.
// The CSV is only returned after the audit entry is saved: if the log cannot record the export, nothing is handed over.
router.post('/export', requirePermission('audit_log', 'full'), exportLimiter, async (req, res, next) => {
  try {
    const filter = buildFilter(req, req.body ?? {});
    const found = await AuditLog.find(filter).sort({ time: -1 }).limit(EXPORT_MAX_ROWS + 1).lean();
    const truncated = found.length > EXPORT_MAX_ROWS;
    const rows = truncated ? found.slice(0, EXPORT_MAX_ROWS) : found;

    const b = req.body ?? {};
    await auditLog({
      req,
      action: 'audit.export',
      targetType: 'audit_log',
      after: {
        rowCount: rows.length,
        truncated,
        filters: Object.fromEntries(
          ['adminId', 'action', 'targetType', 'targetId', 'result', 'from', 'to'].filter((k) => typeof b[k] === 'string' && b[k]).map((k) => [k, b[k]])
        ),
      },
      strict: true,
    });

    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
    res.json({ data: { filename: `audit-log-${day}.csv`, rowCount: rows.length, truncated, csv: toCsv(rows) } });
  } catch (err) {
    next(err);
  }
});

// GET /admin/audit/:id
router.get('/:id', requirePermission('audit_log', 'view'), async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Audit entry not found');
    const d = await AuditLog.findById(req.params.id).lean();
    if (!d || (req.access.scope === 'own' && d.adminId !== req.user.id)) throw httpError(404, 'NOT_FOUND', 'Audit entry not found');
    res.json({ data: toItem(d) });
  } catch (err) {
    next(err);
  }
});

export default router;
