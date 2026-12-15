/*
  SYSTEM MODULE: System health (P23)

    GET   /admin/system/health            everything the page shows            (system_health:view)
    PATCH /admin/system/maintenance       turn maintenance mode on or off      (system_health:full, audited)
    POST  /admin/system/alerts/:id/ack    acknowledge an alert                 (system_health:full, audited)

  Who may do what (core/permissions.js): Super Admin everything; Operations and Analyst view only;
  Safety none.

  WHAT IS REAL TODAY
    - Admin API: uptime, version, response time (95th percentile) and error rate of its own requests.
    - MongoDB: connected or not, and how long a ping takes.
    - Other services (Identity, Rides, Bookings, Notifications, Tracking): their /health endpoint, if
      you list it in HEALTH_SERVICES, for example:
        HEALTH_SERVICES=Identity Service=http://localhost:4001/health,Rides=http://localhost:4002/health
      A service may answer { "status": "ok", "version": "1.2.0", "uptimeSeconds": 3600,
      "p95Ms": 120, "errorRate": 0.001, "instances": 2 }. Only "status" is needed.
    - Open WebSocket connections of the live map.
    - Alerts, maintenance mode and the last 100 server errors of the Admin API.

  NOT CONNECTED YET (shown as "not_configured", never as made-up numbers)
    Redis, Kafka, maps / SMS / email / push / file storage providers, background jobs, and
    "clear cache" (there is no cache to clear). They are added here when those parts exist.

  Maintenance mode is only SAVED here. The apps must read it (for example through an Identity
  internal endpoint) before it changes anything for passengers and drivers.
*/
import express from 'express';
import mongoose from 'mongoose';
import { requirePermission } from '../../core/permissions.js';
import { httpError } from '../../core/httpError.js';
import { auditLog } from '../../core/audit.js';
import { metricsSnapshot, recentErrors } from './system.metrics.js';
import { SystemAlert, SystemSetting } from './system.models.js';

const router = express.Router();

const CHECK_TIMEOUT_MS = 3000;
const SLOW_MS = 1500;          // an answer slower than this counts as "degraded"
const P95_TARGET_MS = 3000;    // NFR-01: response time under 3 seconds
const MIN_REQUESTS = 20;       // fewer requests than this is too little to judge error rate or speed
const KNOWN_SERVICES = ['Identity Service', 'Rides', 'Bookings', 'Notifications', 'Tracking'];
const WS_SNAPSHOT_SECONDS = 7; // how often live.ws.js pushes a snapshot

// The live map's WebSocket server is handed over once, from app.js, so we can count connections.
let liveServer = null;
export function registerLiveServer(wss) {
  liveServer = wss;
}

const dbReady = () => mongoose.connection.readyState === 1;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === 'string' && v.length <= 40 ? v : null);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------- reading HEALTH_SERVICES
// "Name=http://host:port/health,Other=http://..."  ->  [{ name, url }]. Anything malformed is skipped.
export function parseServices(raw = process.env.HEALTH_SERVICES || '') {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const i = entry.indexOf('=');
      if (i < 1) return null;
      const name = entry.slice(0, i).trim();
      try {
        const url = new URL(entry.slice(i + 1).trim());
        return ['http:', 'https:'].includes(url.protocol) && name ? { name, url: url.toString() } : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const emptyService = (name, status, message = null) => ({
  name, status, latencyMs: null, version: null, uptimeSeconds: null, p95Ms: null, errorRate: null, instances: null, message,
});

// Calls one service's /health. The error text is generic on purpose: it never shows addresses to the browser.
async function checkService({ name, url }) {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    const latencyMs = Date.now() - started;
    const body = await res.json().catch(() => null);
    const healthy = res.ok && (body?.status === undefined || ['ok', 'up', 'healthy'].includes(String(body.status).toLowerCase()));
    let status = healthy ? 'ok' : 'down';
    if (status === 'ok' && latencyMs > SLOW_MS) status = 'degraded';
    return {
      name, status, latencyMs,
      version: str(body?.version), uptimeSeconds: num(body?.uptimeSeconds), p95Ms: num(body?.p95Ms),
      errorRate: num(body?.errorRate), instances: num(body?.instances),
      message: status === 'down' ? `The health check answered ${res.status}.` : status === 'degraded' ? 'The service answers slowly.' : null,
    };
  } catch (err) {
    return emptyService(name, 'down', err?.name === 'TimeoutError' ? 'The health check timed out.' : 'The service cannot be reached.');
  }
}

async function checkMongo() {
  if (!dbReady()) return { name: 'MongoDB', status: 'down', pingMs: null, message: 'Not connected.' };
  const started = Date.now();
  try {
    await withTimeout(mongoose.connection.db.admin().ping(), 2000);
    const pingMs = Date.now() - started;
    return { name: 'MongoDB', status: pingMs > 500 ? 'degraded' : 'ok', pingMs, message: pingMs > 500 ? 'The database answers slowly.' : null };
  } catch {
    return { name: 'MongoDB', status: 'down', pingMs: null, message: 'The database did not answer.' };
  }
}

function adminApiCard(m) {
  let status = 'ok';
  let message = null;
  const enough = m.requests >= MIN_REQUESTS; // one early error must not turn the card amber
  if (enough && m.errorRate > 0.05) { status = 'degraded'; message = 'More than 5% of recent requests failed.'; }
  if (enough && m.p95Ms > P95_TARGET_MS) { status = 'degraded'; message = 'Responses are slower than the 3 second target.'; }
  return {
    name: 'Admin API', status, latencyMs: null,
    version: process.env.npm_package_version || null,
    uptimeSeconds: Math.round(process.uptime()),
    p95Ms: m.p95Ms, errorRate: m.errorRate, instances: 1, message,
  };
}

const NOT_CONNECTED = (names) => names.map((name) => ({ name, status: 'not_configured', message: null }));
const worst = (statuses) => (statuses.includes('down') ? 'down' : statuses.includes('degraded') ? 'degraded' : 'ok');

// ---------------------------------------------------------------- alerts
// Failing check -> open alert (one per key). Passing check -> its open alert closes.
async function syncAlerts(checks) {
  if (!dbReady()) return;
  const now = new Date();
  try {
    for (const c of checks.filter((x) => x.failing)) {
      try {
        await SystemAlert.updateOne(
          { key: c.key, open: true },
          { $set: { service: c.service, severity: c.severity, message: c.message, lastSeenAt: now }, $setOnInsert: { firstSeenAt: now } },
          { upsert: true }
        );
      } catch (err) {
        if (err?.code !== 11000) throw err; // 11000 = another request opened the same alert first, which is fine
      }
    }
    const okKeys = checks.filter((x) => !x.failing).map((x) => x.key);
    if (okKeys.length) await SystemAlert.updateMany({ key: { $in: okKeys }, open: true }, { $set: { open: false, resolvedAt: now } });
  } catch (err) {
    console.error('[system] could not update alerts:', err.message); // the page still works without alerts
  }
}

const toAlert = (a) => ({
  id: String(a._id),
  service: a.service,
  severity: a.severity,
  message: a.message,
  firstSeenAt: a.firstSeenAt,
  lastSeenAt: a.lastSeenAt,
  acknowledgedAt: a.acknowledgedAt || null,
  acknowledgedBy: a.acknowledgedBy?.name || null,
});

async function loadAlerts() {
  if (!dbReady()) return [];
  try {
    const rows = await SystemAlert.find({ open: true }).sort({ firstSeenAt: -1 }).limit(50).lean();
    return rows.map(toAlert);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- maintenance mode
const MAINTENANCE_OFF = { enabled: false, message: '', returnAt: null };

async function readMaintenance() {
  if (!dbReady()) return { ...MAINTENANCE_OFF, updatedAt: null, updatedBy: null };
  const doc = await SystemSetting.findOne({ key: 'maintenance' }).lean();
  return { ...MAINTENANCE_OFF, ...(doc?.value || {}), updatedAt: doc?.updatedAt || null, updatedBy: doc?.updatedBy?.name || null };
}

// ---------------------------------------------------------------- GET /admin/system/health
router.get('/health', requirePermission('system_health', 'view'), async (req, res) => {
  const configured = parseServices();

  const [mongo, checkedServices, maintenance] = await Promise.all([
    checkMongo(),
    Promise.all(configured.map(checkService)),
    readMaintenance().catch(() => ({ ...MAINTENANCE_OFF, updatedAt: null, updatedBy: null })),
  ]);

  const metrics = metricsSnapshot();
  const adminApi = adminApiCard(metrics);

  // The design's service list in its order, then any extra service listed in HEALTH_SERVICES
  const checkedByName = new Map(checkedServices.map((s) => [s.name.toLowerCase(), s]));
  const services = [
    ...KNOWN_SERVICES.map((n) => checkedByName.get(n.toLowerCase()) || emptyService(n, 'not_configured')),
    ...checkedServices.filter((s) => !KNOWN_SERVICES.some((n) => n.toLowerCase() === s.name.toLowerCase())),
    adminApi,
  ];

  // Alerts: every real check that is not healthy
  const checks = [
    ...services.filter((s) => s.status !== 'not_configured').map((s) => ({
      key: `service:${slug(s.name)}`, service: s.name, failing: s.status !== 'ok',
      severity: s.status === 'down' ? 'critical' : 'warning',
      message: s.status === 'down' ? `${s.name} is down.` : `${s.name} is slow or returning errors.`,
    })),
    {
      key: 'dependency:mongodb', service: 'MongoDB', failing: mongo.status !== 'ok',
      severity: mongo.status === 'down' ? 'critical' : 'warning',
      message: mongo.status === 'down' ? 'MongoDB is not reachable.' : 'MongoDB answers slowly.',
    },
  ];
  await syncAlerts(checks);
  const alerts = await loadAlerts();

  const dependencies = [mongo, ...NOT_CONNECTED(['Redis', 'Kafka'])];
  const connected = [...services, ...dependencies].filter((x) => x.status !== 'not_configured').map((x) => x.status);

  res.json({
    data: {
      generatedAt: new Date().toISOString(),
      summary: { status: worst(connected) },
      services,
      dependencies,
      providers: NOT_CONNECTED(['Maps and routing', 'SMS and OTP', 'Email', 'Push notifications', 'File storage']),
      jobs: NOT_CONNECTED(['Request-expiry timers', 'Document-expiry reminders', 'Cleanup of old location data']),
      live: { connections: liveServer ? liveServer.clients.size : null, snapshotIntervalSeconds: WS_SNAPSHOT_SECONDS },
      targets: [
        { key: 'admin_api_p95', label: 'Admin API response time, 95th percentile', target: 'under 3 seconds', measured: metrics.p95Ms !== null, valueMs: metrics.p95Ms, ok: metrics.p95Ms === null ? null : metrics.p95Ms <= P95_TARGET_MS },
        { key: 'search_p95', label: 'Search response time, 95th percentile (NFR-01)', target: 'under 3 seconds', measured: false, valueMs: null, ok: null },
        { key: 'live_delivery', label: 'Live location delivered (NFR-02)', target: 'within 2 seconds', measured: false, valueMs: null, ok: null },
        { key: 'availability', label: 'Availability (NFR-04)', target: '99 percent', measured: false, valueMs: null, ok: null },
      ],
      requests: { windowMinutes: metrics.windowMinutes, count: metrics.requests },
      alerts,
      errors: recentErrors(),
      maintenance,
    },
  });
});

// ---------------------------------------------------------------- PATCH /admin/system/maintenance
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

router.patch('/maintenance', requirePermission('system_health', 'full'), async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.enabled !== 'boolean') throw httpError(400, 'VALIDATION_ERROR', 'enabled must be true or false.');

  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 300) throw httpError(400, 'VALIDATION_ERROR', 'A reason of 5 to 300 characters is required.');

  let message = '';
  let returnAt = null;
  if (body.enabled) {
    message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 200) throw httpError(400, 'VALIDATION_ERROR', 'Enter the message the apps will show (up to 200 characters).');
    if (body.returnAt !== undefined && body.returnAt !== null && body.returnAt !== '') {
      if (typeof body.returnAt !== 'string' || !ISO_DATE_TIME.test(body.returnAt) || Number.isNaN(Date.parse(body.returnAt))) {
        throw httpError(400, 'VALIDATION_ERROR', 'returnAt must be a date and time, for example 2026-12-20T18:30:00.000Z.');
      }
      if (Date.parse(body.returnAt) <= Date.now()) throw httpError(400, 'VALIDATION_ERROR', 'The expected return time must be in the future.');
      returnAt = new Date(body.returnAt);
    }
  }
  if (!dbReady()) throw httpError(503, 'DB_UNAVAILABLE', 'The database is not connected, so nothing was changed.');

  const before = await readMaintenance();
  const after = { enabled: body.enabled, message, returnAt };

  // Audit FIRST and strictly: if the entry cannot be saved, maintenance mode is not changed.
  await auditLog({
    req, action: 'config.update', targetType: 'setting', targetId: 'maintenance', reason, strict: true,
    before: { enabled: before.enabled, message: before.message, returnAt: before.returnAt },
    after: { enabled: after.enabled, message: after.message, returnAt: after.returnAt },
  });

  const saved = await SystemSetting.findOneAndUpdate(
    { key: 'maintenance' },
    { $set: { value: after, updatedBy: { id: req.user.id, name: req.user.name } } },
    { upsert: true, returnDocument: 'after', lean: true }
  );
  res.json({ data: { ...MAINTENANCE_OFF, ...(saved?.value || after), updatedAt: saved?.updatedAt || null, updatedBy: req.user.name || null } });
});

// ---------------------------------------------------------------- POST /admin/system/alerts/:id/ack
router.post('/alerts/:id/ack', requirePermission('system_health', 'full'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'NOT_FOUND', 'Alert not found.');
  if (!dbReady()) throw httpError(503, 'DB_UNAVAILABLE', 'The database is not connected.');

  // Only an alert that is still open and not yet acknowledged
  const result = await SystemAlert.updateOne(
    { _id: req.params.id, open: true, acknowledgedAt: null },
    { $set: { acknowledgedAt: new Date(), acknowledgedBy: { id: req.user.id, name: req.user.name } } }
  );
  if (!result.matchedCount) throw httpError(404, 'NOT_FOUND', 'Alert not found, already acknowledged or already resolved.');

  await auditLog({ req, action: 'system.alert_ack', targetType: 'system_alert', targetId: req.params.id });
  res.json({ data: { ok: true } });
});

export default router;
