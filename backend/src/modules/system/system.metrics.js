/*
  SYSTEM HEALTH: request metrics for the Admin API itself (P23).

  A small middleware remembers how long each request took and how it ended, for the last 15 minutes
  (at most 5000 requests), and the last 100 server errors. It lives in memory, so it starts empty
  when the server restarts, and each server instance only knows its own requests.

  PRIVACY: only the method, the route pattern (for example "/admin/users/:id") and the status are kept.
  Never the query string (it can hold tokens or search text) and never the body.
*/
const WINDOW_MS = 15 * 60 * 1000;
const MAX_SAMPLES = 5000;
const MAX_ERRORS = 100;

let samples = []; // { t, ms, status }
let errors = [];  // newest last

// p = 95 means "95 out of 100 requests were this fast or faster". Input must be sorted ascending.
export function percentile(sortedAsc, p) {
  if (!sortedAsc.length) return null;
  const index = Math.ceil((p / 100) * sortedAsc.length) - 1;
  return sortedAsc[Math.min(sortedAsc.length - 1, Math.max(0, index))];
}

export function requestMetrics(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const now = Date.now();
    samples.push({ t: now, ms, status: res.statusCode });
    if (samples.length > MAX_SAMPLES) samples = samples.slice(-MAX_SAMPLES);

    if (res.statusCode >= 500) {
      errors.push({
        time: new Date(now).toISOString(),
        method: req.method,
        route: `${req.baseUrl || ''}${req.route?.path || ''}` || '(no matching route)',
        status: res.statusCode,
      });
      if (errors.length > MAX_ERRORS) errors = errors.slice(-MAX_ERRORS);
    }
  });
  next();
}

// What the P23 card for the Admin API shows
export function metricsSnapshot(now = Date.now()) {
  const recent = samples.filter((s) => s.t >= now - WINDOW_MS);
  const sorted = recent.map((s) => s.ms).sort((a, b) => a - b);
  const failed = recent.filter((s) => s.status >= 500).length;
  return {
    windowMinutes: WINDOW_MS / 60000,
    requests: recent.length,
    errorRate: recent.length ? failed / recent.length : null,
    p50Ms: sorted.length ? Math.round(percentile(sorted, 50)) : null,
    p95Ms: sorted.length ? Math.round(percentile(sorted, 95)) : null,
  };
}

export const recentErrors = () => [...errors].reverse(); // newest first

export function resetMetrics() { // for tests
  samples = [];
  errors = [];
}
