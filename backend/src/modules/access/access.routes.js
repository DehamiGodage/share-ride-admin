/*
  ACCESS REQUESTS (P26, the "Request access" button on the 403 page)        mounted at /admin/access-requests

    POST /admin/access-requests   { path, area, level?, note? }

  Open to every signed-in admin (that is the point: they were refused a page). It does not grant anything.
  It writes one audit entry, action "access.request", which a Super Admin sees in the Audit log. There is no
  other store, so nothing here can be used to change a role.
  Limit: 5 requests per admin every 15 minutes.
*/
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { permissionsFor } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';

const router = express.Router();
router.use(rateLimit({
  windowMs: 15 * 60000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin:${req.user?.id ?? 'unknown'}`,
  skip: () => process.env.NODE_ENV === 'test',
  handler: (req, res, next) => next(httpError(429, 'RATE_LIMITED', 'You already sent several requests. Please wait a few minutes.')),
}));

const AREAS = new Set(Object.keys(permissionsFor('super_admin')));
const LEVELS = new Set(['view', 'suspend', 'send', 'full']);

router.post('/', async (req, res) => {
  const b = req.body ?? {};
  const path = typeof b.path === 'string' ? b.path.trim() : '';
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 200) throw httpError(400, 'VALIDATION_ERROR', 'path must be a page address such as /audit');
  if (typeof b.area !== 'string' || !AREAS.has(b.area)) throw httpError(400, 'VALIDATION_ERROR', 'area is not a known area');
  const level = b.level === undefined ? 'view' : b.level;
  if (!LEVELS.has(level)) throw httpError(400, 'VALIDATION_ERROR', 'level must be view, suspend, send or full');
  const note = b.note === undefined || b.note === null ? '' : b.note;
  if (typeof note !== 'string' || note.trim().length > 300) throw httpError(400, 'VALIDATION_ERROR', 'note can be up to 300 characters');

  await auditLog({
    req, action: 'access.request', targetType: 'page', targetId: path.split('?')[0],
    reason: note.trim() || undefined,
    after: { area: b.area, level, currentRole: req.user.role },
  });
  res.status(201).json({ data: { ok: true } });
});

export default router;