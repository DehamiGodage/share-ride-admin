/*
  P23 SYSTEM HEALTH (route /system)

  Shows, service by service, whether the platform is healthy. Data: GET /admin/system/health,
  refreshed every 30 seconds while the tab is visible.

  Who sees what (team permission matrix, area "system_health"):
    Super Admin           everything, plus Acknowledge on alerts and the Maintenance switch
    Operations, Analyst   view only
    Safety                no access (the menu hides the page and the API answers 403)
  The buttons are hidden for roles that can't use them. The BACKEND still checks every request.

  Parts the platform cannot measure yet (Redis, Kafka, providers, background jobs) are shown as
  "Not connected yet", never with made-up numbers.
*/
import { useEffect, useState } from 'react';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { ConfirmDialog, ErrorState, LoadingSkeleton, useToast } from '../../shared/components';
import { formatDateTime } from '../../shared/utils/format.js';
import { STATUS, SUMMARY_TEXT, formatMs, formatRate, formatUptime } from './health.js';
import './system.css';

const REFRESH_MS = 30000;
const MAINTENANCE_REASONS = ['Planned maintenance', 'Incident response', 'Deployment', 'Testing'];

function Chip({ status }) {
  const s = STATUS[status] || STATUS.not_configured;
  return <span className={`chip ${s.chip}`}><span aria-hidden="true">{s.icon}</span>{s.label}</span>;
}

function Stat({ label, value }) {
  return <div className="sys-stat"><dt>{label}</dt><dd>{value}</dd></div>;
}

function ServiceCard({ s }) {
  return (
    <article className="card sys-card">
      <header className="sys-card__head">
        <h3>{s.name}</h3>
        <Chip status={s.status} />
      </header>
      {s.status === 'not_configured' ? (
        <p className="sys-muted">No health check is connected for this service yet.</p>
      ) : (
        <dl className="sys-stats">
          <Stat label="Answer time" value={formatMs(s.latencyMs)} />
          <Stat label="Version" value={s.version || '–'} />
          <Stat label="Uptime" value={formatUptime(s.uptimeSeconds)} />
          <Stat label="95th percentile" value={formatMs(s.p95Ms)} />
          <Stat label="Error rate" value={formatRate(s.errorRate)} />
          <Stat label="Instances" value={s.instances ?? '–'} />
        </dl>
      )}
      {s.message && <p className="sys-note">{s.message}</p>}
    </article>
  );
}

// A simple list of name + status (+ detail), used for dependencies, providers and jobs
function StatusTable({ id, title, hint, rows }) {
  return (
    <section className="card sys-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {hint && <p className="sys-muted">{hint}</p>}
      <div className="sys-scroll">
        <table className="sys-table">
          <thead><tr><th>Name</th><th>Status</th><th>Details</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td><Chip status={r.status} /></td>
                <td>{r.pingMs !== undefined && r.pingMs !== null ? `Ping ${formatMs(r.pingMs)}` : r.message || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function SystemHealthPage() {
  const { can } = useAuth();
  const toast = useToast();
  const canAct = can('system_health', 'full');

  const [auto, setAuto] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [state, setState] = useState({ status: 'loading', data: null, error: '', refreshError: '' });

  // Maintenance form and its confirmation dialog
  const [form, setForm] = useState({ message: '', returnAt: '' });
  const [formError, setFormError] = useState('');
  const [confirm, setConfirm] = useState(null); // 'on' | 'off' | null

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setRefreshing(true);
      try {
        const { data } = await api.get('/admin/system/health');
        if (!cancelled) setState({ status: 'ready', data, error: '', refreshError: '' });
      } catch (err) {
        if (cancelled) return;
        // Keep showing the last good data, and say the refresh failed
        setState((s) => (s.data ? { ...s, refreshError: err.message } : { status: 'error', data: null, error: err.message, refreshError: '' }));
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    }
    load();
    if (!auto) return () => { cancelled = true; };
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [reloadKey, auto]);

  const reload = () => setReloadKey((k) => k + 1);

  async function acknowledge(alert) {
    try {
      await api.post(`/admin/system/alerts/${alert.id}/ack`, {});
      toast.success('Alert acknowledged.');
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  function askMaintenance(turnOn) {
    if (turnOn) {
      if (!form.message.trim()) { setFormError('Enter the message the apps will show.'); return; }
      if (form.returnAt && new Date(form.returnAt).getTime() <= Date.now()) { setFormError('The expected return time must be in the future.'); return; }
    }
    setFormError('');
    setConfirm(turnOn ? 'on' : 'off');
  }

  async function doMaintenance(reason) {
    const turnOn = confirm === 'on';
    setConfirm(null);
    const body = turnOn
      ? { enabled: true, message: form.message.trim(), reason, ...(form.returnAt && { returnAt: new Date(form.returnAt).toISOString() }) }
      : { enabled: false, reason };
    try {
      await api.patch('/admin/system/maintenance', body);
      toast.success(turnOn ? 'Maintenance mode is on.' : 'Maintenance mode is off.');
      if (!turnOn) setForm({ message: '', returnAt: '' });
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const { status, data, error, refreshError } = state;

  return (
    <section className="sys">
      <header className="sys__head">
        <div>
          <h1>System health</h1>
          <p className="sys__sub">
            {data ? `Updated ${formatDateTime(data.generatedAt)}` : 'Checking the platform…'}
          </p>
        </div>
        <div className="sys__tools">
          <label className="sys__auto">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            Refresh every 30 seconds
          </label>
          <button type="button" className="btn" onClick={reload} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh now'}
          </button>
        </div>
      </header>

      {status === 'loading' && <LoadingSkeleton lines={8} />}
      {status === 'error' && <ErrorState message={error} onRetry={reload} />}

      {data && (
        <>
          {refreshError && (
            <p className="sys-warn" role="alert">
              Could not refresh ({refreshError}). Showing the data from {formatDateTime(data.generatedAt)}.
            </p>
          )}

          {/* ---------- Overall ---------- */}
          <div className={`sys-banner sys-banner--${data.summary.status}`} role="status">
            <Chip status={data.summary.status} />
            <span>{SUMMARY_TEXT[data.summary.status]}</span>
          </div>

          {data.maintenance.enabled && (
            <p className="sys-warn" role="status">
              <strong>Maintenance mode is on.</strong> {data.maintenance.message}
              {data.maintenance.returnAt ? ` Expected back ${formatDateTime(data.maintenance.returnAt)}.` : ''}
            </p>
          )}

          {/* ---------- Alerts ---------- */}
          <section className="card sys-section" aria-labelledby="sys-alerts">
            <h2 id="sys-alerts">Alerts</h2>
            {data.alerts.length === 0 ? (
              <p className="sys-muted">No open alerts.</p>
            ) : (
              <ul className="sys-alerts">
                {data.alerts.map((a) => (
                  <li key={a.id} className="sys-alert">
                    <span className={`chip ${a.severity === 'critical' ? 'chip--red' : 'chip--amber'}`}>
                      <span aria-hidden="true">{a.severity === 'critical' ? '✕' : '!'}</span>
                      {a.severity === 'critical' ? 'Critical' : 'Warning'}
                    </span>
                    <div className="sys-alert__text">
                      <strong>{a.message}</strong>
                      <span className="sys-muted">
                        Since {formatDateTime(a.firstSeenAt)}
                        {a.acknowledgedAt ? ` · Acknowledged by ${a.acknowledgedBy || 'an admin'}` : ''}
                      </span>
                    </div>
                    {canAct && !a.acknowledgedAt && (
                      <button type="button" className="btn" onClick={() => acknowledge(a)}>
                        Acknowledge<span className="sr-only"> {a.message}</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ---------- Services ---------- */}
          <h2 className="sys__h2" id="sys-services">Services</h2>
          <div className="sys-grid" aria-labelledby="sys-services">
            {data.services.map((s) => <ServiceCard key={s.name} s={s} />)}
          </div>

          <StatusTable id="sys-deps" title="Dependencies" rows={data.dependencies} />

          {/* ---------- Live tracking and targets ---------- */}
          <div className="sys-two">
            <section className="card sys-section" aria-labelledby="sys-live">
              <h2 id="sys-live">Live tracking</h2>
              <dl className="sys-stats">
                <Stat label="Open WebSocket connections" value={data.live.connections ?? '–'} />
                <Stat label="Snapshot every" value={`${data.live.snapshotIntervalSeconds} s`} />
              </dl>
              <p className="sys-muted">Location updates per second are not measured yet.</p>
            </section>

            <section className="card sys-section" aria-labelledby="sys-targets">
              <h2 id="sys-targets">Targets</h2>
              <div className="sys-scroll">
                <table className="sys-table">
                  <thead><tr><th>Measure</th><th>Target</th><th>Now</th></tr></thead>
                  <tbody>
                    {data.targets.map((t) => (
                      <tr key={t.key}>
                        <td>{t.label}</td>
                        <td>{t.target}</td>
                        <td>
                          {!t.measured ? <span className="sys-muted">Not measured yet</span> : (
                            <>
                              {formatMs(t.valueMs)}{' '}
                              <span className={`chip ${t.ok ? 'chip--green' : 'chip--red'}`}>
                                <span aria-hidden="true">{t.ok ? '✓' : '✕'}</span>{t.ok ? 'Meets target' : 'Misses target'}
                              </span>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sys-muted">
                Admin API figures cover the last {data.requests.windowMinutes} minutes ({data.requests.count} requests).
              </p>
            </section>
          </div>

          <StatusTable id="sys-providers" title="External providers" hint="Success rate and last error will appear here when each provider is connected." rows={data.providers} />
          <StatusTable id="sys-jobs" title="Background jobs" hint="Last run time and result will appear here when the jobs report in." rows={data.jobs} />

          {/* ---------- Errors ---------- */}
          <section className="card sys-section" aria-labelledby="sys-errors">
            <h2 id="sys-errors">Recent errors in the Admin API</h2>
            {data.errors.length === 0 ? (
              <p className="sys-muted">No server errors since the Admin API started.</p>
            ) : (
              <div className="sys-scroll">
                <table className="sys-table">
                  <thead><tr><th>Time</th><th>Request</th><th>Status</th></tr></thead>
                  <tbody>
                    {data.errors.map((e) => (
                      <tr key={`${e.time}-${e.method}-${e.route}`}>
                        <td>{formatDateTime(e.time)}</td>
                        <td><code>{e.method} {e.route}</code></td>
                        <td>{e.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* ---------- Maintenance ---------- */}
          <section className="card sys-section" aria-labelledby="sys-maint">
            <h2 id="sys-maint">Maintenance mode</h2>
            <p className="sys-muted">
              When it is on, the apps show your message instead of letting people book. Turning it on or off is recorded in the audit log.
            </p>
            <p>
              <span className={`chip ${data.maintenance.enabled ? 'chip--amber' : 'chip--green'}`}>
                <span aria-hidden="true">{data.maintenance.enabled ? '!' : '✓'}</span>
                {data.maintenance.enabled ? 'On' : 'Off'}
              </span>
              {data.maintenance.updatedBy && (
                <span className="sys-muted"> Last changed by {data.maintenance.updatedBy}{data.maintenance.updatedAt ? ` on ${formatDateTime(data.maintenance.updatedAt)}` : ''}.</span>
              )}
            </p>

            {canAct && !data.maintenance.enabled && (
              <form className="sys-form" onSubmit={(e) => { e.preventDefault(); askMaintenance(true); }}>
                <div className="sys-field">
                  <label htmlFor="sys-msg">Message shown in the apps</label>
                  <input id="sys-msg" className="sys-input" maxLength={200} value={form.message}
                    onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} />
                </div>
                <div className="sys-field">
                  <label htmlFor="sys-return">Expected return (optional)</label>
                  <input id="sys-return" className="sys-input" type="datetime-local" value={form.returnAt}
                    onChange={(e) => setForm((f) => ({ ...f, returnAt: e.target.value }))} />
                </div>
                {formError && <p className="sys-error" role="alert">{formError}</p>}
                <div><button type="submit" className="btn btn--danger">Turn on maintenance mode</button></div>
              </form>
            )}
            {canAct && data.maintenance.enabled && (
              <div><button type="button" className="btn btn--primary" onClick={() => askMaintenance(false)}>Turn off maintenance mode</button></div>
            )}
            {!canAct && <p className="sys-muted">Only a Super Admin can change maintenance mode.</p>}
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm === 'on' ? 'Turn on maintenance mode?' : 'Turn off maintenance mode?'}
        message={confirm === 'on'
          ? 'The apps will show your message. This is recorded in the audit log with your name and reason.'
          : 'The apps go back to normal. This is recorded in the audit log with your name and reason.'}
        confirmLabel={confirm === 'on' ? 'Turn on' : 'Turn off'}
        danger={confirm === 'on'}
        requireReason
        reasonOptions={MAINTENANCE_REASONS}
        onConfirm={doMaintenance}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
