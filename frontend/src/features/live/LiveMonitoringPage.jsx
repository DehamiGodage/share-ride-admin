/*
  P13 LIVE MONITORING PAGE (route /live)
  Purpose: see what is happening on the road right now and react quickly to trouble (UC-06, UC-13, FR-44).
  Privacy: approximate (~1 km) positions by default, exact only for active SOS
  or via 15-minute Break-glass with a required written reason.
*/

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Bell, Eye, Lock, Radio, Search, ShieldAlert } from 'lucide-react';
import {
  ConfirmDialog, EmptyState, ErrorState, KpiCard, LoadingSkeleton, MapView, useToast,
} from '../../shared/components';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { getAccessToken } from '../../shared/api/session.js';
import { formatDateTime } from '../../shared/utils/format.js';
import './live.css';

const FILTERS = [
  { key: 'all', label: 'All in progress' },
  { key: 'sos', label: 'With SOS' },
  { key: 'delayed', label: 'Delayed' },
  { key: 'instant_join', label: 'Instant Join active' },
  { key: 'women_only', label: 'Women only' },
];

const BREAK_GLASS_REASONS = [
  'Investigating unacknowledged delay or tracking gap',
  'Responding to safety concern reported by passenger',
  'Coordinating emergency assistance on route',
  'Verifying suspected route deviation',
];

const NOTIFY_REASONS = [
  'Check in regarding route delay',
  'Remind driver to keep GPS location active',
  'Alert about road or weather disruption',
];

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true';

export default function LiveMonitoringPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialRideId = searchParams.get('rideId');
  const { permissions, can, role, devBypass } = useAuth();
  const toast = useToast();

  const canFullMap = can('live_map', 'full');
  const countsOnly = permissions?.live_map?.scope === 'counts' || !canFullMap;

  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${role}:${filter}#${attempt}`;
  const [snapshot, setSnapshot] = useState({
    key: null,
    rides: [],
    counts: {},
    error: null,
    updatedAt: null,
  });
  const [selectedId, setSelectedId] = useState(initialRideId || null);
  const [connMode, setConnMode] = useState(USE_MOCKS ? 'mock' : 'polling'); // 'ws' | 'polling' | 'mock'
  const [breakGlassTarget, setBreakGlassTarget] = useState(null);
  const [notifyTarget, setNotifyTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loading = snapshot.key !== requestKey && snapshot.rides.length === 0 && !snapshot.error;
  const { rides, counts, error, updatedAt } = snapshot;

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let stale = false;
    api
      .get('/admin/live/rides', { filter })
      .then((res) => {
        if (stale) return;
        setSnapshot({
          key: requestKey,
          rides: res.data || [],
          counts: res.meta?.counts || {},
          error: null,
          updatedAt: new Date().toISOString(),
        });
      })
      .catch((err) => {
        if (stale) return;
        setSnapshot((prev) => ({ ...prev, key: requestKey, error: err }));
      });
    return () => {
      stale = true;
    };
  }, [filter, requestKey]);

  // Real-time WebSocket when backend is active, with 8-second polling fallback
  useEffect(() => {
    const poll = setInterval(() => {
      if (!document.hidden) refresh();
    }, 8000);

    if (USE_MOCKS) {
      return () => clearInterval(poll);
    }

    let ws;
    let reconnect;
    let closed = false;
    function connect() {
      if (closed) return;
      const url = new URL('/admin/live', API_BASE.replace(/^http/, 'ws'));
      const token = getAccessToken();
      if (token) url.searchParams.set('token', token);
      else if (devBypass) url.searchParams.set('role', role);
      try {
        ws = new WebSocket(url);
        ws.onopen = () => { if (!closed) setConnMode('ws'); };
        ws.onmessage = (evt) => {
          if (closed) return;
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'live.snapshot' && Array.isArray(msg.data)) {
              setSnapshot((prev) => ({
                ...prev, rides: msg.data, counts: msg.counts || prev.counts,
                error: null, updatedAt: new Date().toISOString(),
              }));
            }
          } catch { /* Ignore invalid frames. */ }
        };
        ws.onerror = () => ws.close();
        ws.onclose = () => {
          if (closed) return;
          setConnMode('polling');
          refresh();
          reconnect = setTimeout(connect, 8000);
        };
      } catch {
        setConnMode('polling');
        reconnect = setTimeout(connect, 8000);
      }
    }
    connect();
    return () => {
      closed = true;
      clearInterval(poll);
      clearTimeout(reconnect);
      if (ws) ws.close();
    };
  }, [refresh, role, devBypass]);

  const visibleRides = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (countsOnly) return [];
    return rides.map(r => {
      if (!r.hasSos && r.breakGlassActive && Date.parse(r.breakGlassExpiresAt) <= clock) {
        const round = n => Math.round(n * 100) / 100;
        return { ...r, approximate: true, breakGlassActive: false, position: r.position ? { lat: round(r.position.lat), lng: round(r.position.lng) } : null };
      }
      return r;
    }).filter((r) => {
      if (filter === 'sos' && !r.hasSos) return false;
      if (filter === 'delayed' && !r.delayed) return false;
      if (filter === 'instant_join' && !(r.modes || []).includes('instant_join')) return false;
      if (filter === 'women_only' && r.preference !== 'women_only') return false;
      if (!q) return true;
      return `${r.rideId} ${r.from} ${r.to} ${r.driver?.name || ''}`.toLowerCase().includes(q);
    });
  }, [rides, filter, search, countsOnly, clock]);

  const selectedRide = useMemo(
    () => visibleRides.find((r) => r.rideId === selectedId) || visibleRides[0] || null,
    [visibleRides, selectedId]
  );

  function selectRide(rideId) {
    setSelectedId(rideId);
    const next = new URLSearchParams(searchParams);
    if (rideId) next.set('rideId', rideId);
    else next.delete('rideId');
    setSearchParams(next, { replace: true });
  }

  async function handleBreakGlass(reason) {
    const target = breakGlassTarget;
    setBreakGlassTarget(null);
    if (!target) return;
    setBusy(true);
    try {
      await api.post(`/admin/live/${target.rideId}/break-glass`, { reason });
      toast.success(`Exact location unlocked for ${target.rideId} for 15 minutes (audited).`);
      refresh();
    } catch (err) {
      toast.error(err.message || 'Could not enable break-glass view.');
    } finally {
      setBusy(false);
    }
  }

  function handleNotifyDriver() {
    const target = notifyTarget;
    setNotifyTarget(null);
    if (!target) return;
    toast.error('Operational driver alerts are unavailable until the notification service supports them.');
  }

  const liveMarkers = useMemo(
    () =>
      visibleRides
        .filter((r) => r.position && typeof r.position.lat === 'number')
        .map((r) => ({
          id: r.rideId,
          label: `${r.rideId} · ${r.from} → ${r.to}`,
          badge: r.hasSos ? 'SOS' : `${r.passengerCount}/${r.seatsTotal}`,
          lat: r.position.lat,
          lng: r.position.lng,
          status: r.status,
          approximate: r.approximate,
        })),
    [visibleRides]
  );

  const selectedRoutes = useMemo(() => {
    if (!selectedRide || !selectedRide.routePoints?.length) return [];
    return [{ id: selectedRide.rideId, points: selectedRide.routePoints }];
  }, [selectedRide]);

  return (
    <section className="live">
      <header className="live__head">
        <div>
          <h1>Live monitoring</h1>
          <p className="live__sub">
            {countsOnly
              ? 'Counts-only access for your role. Live vehicle coordinates are restricted.'
              : 'Approximate positions (~1 km) are shown by default. Exact locations unlock for active SOS or 15-minute Break-glass.'}
          </p>
        </div>

        <div className="live__conn" role="status">
          <span
            className={`live__conn-dot ${
              connMode === 'ws' ? '' : connMode === 'polling' ? 'live__conn-dot--poll' : 'live__conn-dot--off'
            }`}
            aria-hidden="true"
          />
          <span>
            {connMode === 'ws' ? 'WebSocket live' : connMode === 'mock' ? 'Mock feed · 8 s' : 'Polling fallback · 8 s'}
          </span>
          {updatedAt && <span className="live__sub">· {formatDateTime(updatedAt)}</span>}
        </div>
      </header>

      <div className="live__toolbar">
        <div className="live__chips" role="group" aria-label="Live ride filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="live__chip"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
              {typeof counts[f.key] === 'number' && (
                <span className="live__chip-count">{counts[f.key]}</span>
              )}
            </button>
          ))}
        </div>

        <div className="live__search" role="search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search live rides"
            placeholder="Search ride ID, driver or route"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading && <LoadingSkeleton lines={8} />}
      {!loading && error && <ErrorState message={error.message} onRetry={refresh} />}

      {!loading && !error && !countsOnly && visibleRides.length === 0 && (
        <div className="card">
          <EmptyState
            title="No rides in progress right now"
            hint={filter !== 'all' || search ? 'Try resetting the filter chip or search query.' : undefined}
            action={
              filter !== 'all' || search
                ? { label: 'Show all in progress', onClick: () => { setFilter('all'); setSearch(''); } }
                : undefined
            }
          />
        </div>
      )}

      {!loading && !error && (countsOnly || visibleRides.length > 0) && (
        <div className="live__layout">
          {/* ---------- Left (70%): Map + Selected Ride Card ---------- */}
          <div className="live__map-col">
            {countsOnly ? (
              <div className="live__privacy-box">
                <Lock size={28} style={{ color: 'var(--color-primary)', marginBottom: 8 }} aria-hidden="true" />
                <h2>Live map restricted to counts</h2>
                <p className="live__sub" style={{ maxWidth: 420, margin: '6px auto 16px' }}>
                  Per the role permission matrix, only Super Admin and Safety & Support can view live trip positions.
                </p>
                <div className="kpi-grid">
                  <KpiCard label="In progress" value={counts.all ?? visibleRides.length} />
                  <KpiCard label="Active SOS" value={counts.sos ?? 0} tone={(counts.sos ?? 0) > 0 ? 'danger' : 'default'} />
                  <KpiCard label="Delayed" value={counts.delayed ?? 0} tone={(counts.delayed ?? 0) > 0 ? 'warning' : 'default'} />
                  <KpiCard label="Instant Join active" value={counts.instant_join ?? 0} />
                </div>
              </div>
            ) : (
              <MapView
                height={500}
                fitKey={`${filter}-${selectedRide?.rideId || 'all'}`}
                cluster
                routes={selectedRoutes}
                stops={selectedRide?.stops || []}
                liveMarkers={liveMarkers}
                selectedMarkerId={selectedRide?.rideId}
                onSelectMarker={(m) => selectRide(m.id)}
                ariaLabel="Live monitoring map"
              />
            )}

            {selectedRide && (
              <article className="live__selected">
                <div className="live__selected-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{selectedRide.rideId}</strong>
                    <span>{selectedRide.from} → {selectedRide.to}</span>
                    {selectedRide.hasSos && (
                      <span className="live__badge live__badge--sos">
                        <AlertTriangle size={12} aria-hidden="true" /> SOS Active
                      </span>
                    )}
                    {selectedRide.delayed && !selectedRide.hasSos && (
                      <span className="live__badge live__badge--delayed">Delayed</span>
                    )}
                    {!countsOnly && (
                      <span className={`live__badge ${selectedRide.approximate ? 'live__badge--normal' : 'live__badge--exact'}`}>
                        {selectedRide.approximate ? 'Approximate (~1 km)' : selectedRide.breakGlassActive ? 'Exact (Break-glass 15 min)' : 'Exact (SOS)'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="live__selected-meta">
                  <div>
                    <span>Driver</span>
                    <strong>{selectedRide.driver?.name}</strong>
                  </div>
                  <div>
                    <span>Passengers</span>
                    <strong>{selectedRide.passengerCount} / {selectedRide.seatsTotal} seats</strong>
                  </div>
                  <div>
                    <span>Next stop</span>
                    <strong>{selectedRide.nextStop}</strong>
                  </div>
                  <div>
                    <span>Estimated arrival</span>
                    <strong>{formatDateTime(selectedRide.estimatedArrivalAt)}</strong>
                  </div>
                  <div>
                    <span>Last GPS update</span>
                    <strong>{selectedRide.lastUpdateAgeSec} s ago</strong>
                  </div>
                </div>

                <div className="live__selected-actions">
                  <Link className="btn btn--primary" to={`/rides/${selectedRide.rideId}`}>
                    Open ride
                  </Link>
                  {selectedRide.hasSos && (
                    <Link className="btn btn--danger" to={`/safety?sosId=${selectedRide.sosId || ''}`}>
                      <ShieldAlert size={15} aria-hidden="true" /> Open SOS
                    </Link>
                  )}
                  {!countsOnly && (
                    <>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setNotifyTarget(selectedRide)}
                      >
                        <Bell size={15} aria-hidden="true" /> Notify driver
                      </button>
                      {selectedRide.approximate && (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy}
                          onClick={() => setBreakGlassTarget(selectedRide)}
                        >
                          <Eye size={15} aria-hidden="true" /> Break-glass exact view
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            )}
          </div>

          {/* ---------- Right (30%): Priority-Sorted Ride List ---------- */}
          {!countsOnly && <aside className="live__list" aria-label="Rides in progress">
            <div className="live__list-head">
              <span><Radio size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />In progress ({visibleRides.length})</span>
              <span className="live__sub">Priority order</span>
            </div>
            <ul className="live__items">
              {visibleRides.map((r) => {
                const isSelected = selectedRide?.rideId === r.rideId;
                return (
                  <li key={r.rideId}>
                    <button
                      type="button"
                      className={`live__item ${isSelected ? 'live__item--selected' : ''} ${r.hasSos ? 'live__item--sos' : ''}`}
                      onClick={() => selectRide(r.rideId)}
                    >
                      <div className="live__item-top">
                        <strong>{r.rideId} · {r.from} → {r.to}</strong>
                        <span className={`live__badge live__badge--${r.status}`}>
                          {r.hasSos ? 'SOS' : r.delayed ? 'Delayed' : 'On time'}
                        </span>
                      </div>
                      <div className="live__sub">
                        {r.driver?.name} · {r.passengerCount}/{r.seatsTotal} seats · Next: {r.nextStop}
                      </div>
                      <div className="live__sub">
                        GPS {r.lastUpdateAgeSec} s ago · ETA {formatDateTime(r.estimatedArrivalAt)}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(breakGlassTarget)}
        title={`Break-glass exact location for ${breakGlassTarget?.rideId ?? ''}`}
        message="Revealing exact live coordinates bypasses the default 1 km privacy rounding for 15 minutes and writes a permanent live.break_glass entry to the audit log."
        confirmLabel="Unlock exact view (15 min)"
        danger
        requireReason
        reasonOptions={BREAK_GLASS_REASONS}
        onConfirm={handleBreakGlass}
        onCancel={() => setBreakGlassTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(notifyTarget)}
        title={`Notify driver on ${notifyTarget?.rideId ?? ''}`}
        message={`Send an operational push/in-app prompt to ${notifyTarget?.driver?.name ?? 'the driver'}.`}
        confirmLabel="Send notification"
        requireReason
        reasonLabel="Message / reason"
        reasonOptions={NOTIFY_REASONS}
        onConfirm={handleNotifyDriver}
        onCancel={() => setNotifyTarget(null)}
      />
    </section>
  );
}
