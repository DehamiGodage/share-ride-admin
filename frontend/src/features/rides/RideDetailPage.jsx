/*
  P11 RIDE DETAIL PAGE (route /rides/:id)
  Purpose: everything about one journey, including route map, segment seats, bookings,
  pricing, vehicle, tracking summary, timeline and integrity checks (BR-01).
*/

import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Printer, Radio, ShieldAlert } from 'lucide-react';
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, MapView, StatusChip, Timeline, useToast,
} from '../../shared/components';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { formatDate, formatDateTime, formatRs } from '../../shared/utils/format.js';
import './rideDetail.css';

const CANCEL_REASONS = [
  'Safety or compliance concern',
  'Driver requested emergency cancellation',
  'Duplicate or invalid route listing',
  'Suspected policy violation',
];

const FLAG_REASONS = [
  'Unusual fare compared to recommended range',
  'Overbooking or stale request anomaly',
  'Tracking gap needs follow-up',
  'Manual operations check',
];

const MODE_LABELS = {
  advance: 'Advance Booking',
  instant_join: 'Instant Join (2 min)',
  entire_ride: 'Entire ride',
};

const PREF_LABELS = {
  anyone: 'Anyone',
  women_only: 'Women only',
  men_only: 'Men only',
};

function formatDuration(mins) {
  if (!mins && mins !== 0) return '–';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export default function RideDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();

  const canManage = can('rides_bookings', 'full');
  const canOpenDriver = can('users', 'view');

  const [reloads, setReloads] = useState(0);
  const requestKey = `${id}#${reloads}`;
  const [state, setState] = useState({ key: null, ride: null, error: null });
  const loading = state.key !== requestKey;

  useEffect(() => {
    let stale = false;
    api
      .get(`/admin/rides/${id}`)
      .then((res) => {
        if (!stale) setState({ key: requestKey, ride: res.data, error: null });
      })
      .catch((err) => {
        if (!stale) setState({ key: requestKey, ride: null, error: err });
      });
    return () => {
      stale = true;
    };
  }, [id, requestKey]);

  const reload = () => setReloads((n) => n + 1);
  const { ride, error } = state;

  const [dialog, setDialog] = useState(null); // 'cancel' | 'flag' | null
  const [busy, setBusy] = useState(false);

  async function onConfirmAction(reason) {
    const action = dialog;
    setDialog(null);
    setBusy(true);
    try {
      if (action === 'cancel') {
        const res = await api.post(`/admin/rides/${id}/cancel`, { reason });
        setState((s) => ({ ...s, ride: res.data }));
        toast.success(`Ride ${id} cancelled. Accepted passengers have been notified.`);
      } else if (action === 'flag') {
        await api.post(`/admin/rides/${id}/flag`, { reason });
        toast.success(`Ride ${id} flagged for review.`);
        reload();
      }
    } catch (err) {
      toast.error(err.message || 'Could not update ride.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <section className="rd">
        <LoadingSkeleton lines={10} />
      </section>
    );
  }

  if (error?.status === 404) {
    return (
      <section className="rd">
        <EmptyState title="Ride not found" hint="This ride ID does not exist or may have been removed." />
        <p className="rd__center"><Link to="/rides">← Back to Rides</Link></p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rd">
        <ErrorState message={error.message} onRetry={reload} />
      </section>
    );
  }

  const cancellable = canManage && (ride.status === 'published' || ride.status === 'in_progress');
  const routePoints = (ride.stops || []).map((s) => [s.lat, s.lng]);
  const issues = ride.integrityIssues || [];

  return (
    <section className="rd">
      <p className="rd__back">
        <Link to="/rides">← Rides</Link>
      </p>

      {/* ---------- Header ---------- */}
      <header className="rd__head">
        <div>
          <div className="rd__title-row">
            <h1>{ride.id}</h1>
            <StatusChip entity="ride" status={ride.status} />
            {ride.flagged && <span className="rd__pill">Flagged for review</span>}
          </div>
          <p className="rd__meta">
            <strong>{ride.from} → {ride.to}</strong>
            <span>Departure: {formatDateTime(ride.departureAt)}</span>
            <span>{ride.seatsBooked} / {ride.seatsTotal} seats booked</span>
          </p>
        </div>

        <div className="rd__head-right">
          <div className="rd__driver-pill">
            <span className="rd__avatar" aria-hidden="true">
              {(ride.driver?.name || '?').charAt(0).toUpperCase()}
            </span>
            <div>
              <div><strong>{ride.driver?.name}</strong></div>
              <div className="rd__hint" style={{ margin: 0 }}>
                ★ {Number(ride.driver?.rating || 0).toFixed(1)} · Reliability {ride.driver?.reliability ?? '–'}%
              </div>
            </div>
            {canOpenDriver && ride.driver?.id && (
              <Link className="btn rd__no-print" style={{ padding: '4px 8px', fontSize: 12 }} to={`/users/${ride.driver.id}`}>
                Profile
              </Link>
            )}
          </div>

          <div className="rd__no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {ride.status === 'in_progress' && (
              <Link className="btn" to={`/live?rideId=${ride.id}`}>
                <Radio size={15} aria-hidden="true" /> Live map
              </Link>
            )}
            <button type="button" className="btn" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Export PDF
            </button>
            {canManage && !ride.flagged && (
              <button type="button" className="btn" disabled={busy} onClick={() => setDialog('flag')}>
                <ShieldAlert size={15} aria-hidden="true" /> Flag
              </button>
            )}
            {cancellable && (
              <button type="button" className="btn btn--danger" disabled={busy} onClick={() => setDialog('cancel')}>
                {busy ? 'Cancelling…' : 'Cancel ride'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ---------- Integrity Checks Panel ---------- */}
      <div
        className={`rd__integrity ${issues.length > 0 ? 'rd__integrity--warn' : 'rd__integrity--ok'}`}
        role="status"
      >
        <h2>
          {issues.length > 0 ? (
            <>
              <AlertTriangle size={16} aria-hidden="true" />
              Integrity checks: {issues.length} {issues.length === 1 ? 'issue' : 'issues'} detected
            </>
          ) : (
            <>
              <CheckCircle2 size={16} aria-hidden="true" />
              Integrity checks passed (no overbooking, no stale requests, tracking healthy)
            </>
          )}
        </h2>
        {issues.length > 0 && (
          <ul>
            {issues.map((iss, idx) => (
              <li key={idx}>
                <strong>{iss.code}:</strong> {iss.message}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rd__grid">
        {/* ---------- Route Map ---------- */}
        <article className="card rd__card rd__col-8">
          <h2>Route map</h2>
          <MapView
            height={360}
            fitKey={ride.id}
            routes={routePoints.length > 1 ? [{ id: ride.id, points: routePoints }] : []}
            stops={(ride.stops || []).map((s) => ({
              ...s,
              timeLabel: formatDateTime(s.eta),
            }))}
            pins={ride.pins || []}
            liveMarkers={ride.liveMarker ? [ride.liveMarker] : []}
            ariaLabel={`Route map for ${ride.from} to ${ride.to}`}
          />
          <p className="rd__hint">
            Shows route waypoints, planned stops with durations, passenger pickup/drop-off pins
            {ride.liveMarker ? ' and current vehicle position' : ''}.
          </p>
        </article>

        {/* ---------- Journey Summary ---------- */}
        <article className="card rd__card rd__col-4">
          <h2>Journey summary</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Date</dt>
              <dd>{formatDate(ride.departureAt)}</dd>
            </div>
            <div className="rd__field">
              <dt>Start time</dt>
              <dd>{formatDateTime(ride.departureAt)}</dd>
            </div>
            <div className="rd__field">
              <dt>Estimated arrival</dt>
              <dd>{formatDateTime(ride.estimatedArrivalAt)} (incl. stops)</dd>
            </div>
            <div className="rd__field">
              <dt>Distance & duration</dt>
              <dd>{ride.distanceKm} km · {formatDuration(ride.durationMin)}</dd>
            </div>
            <div className="rd__field">
              <dt>Series</dt>
              <dd>
                {ride.isSeries ? (
                  <Link to={`/rides?isSeries=true&q=${encodeURIComponent(ride.from)}`}>
                    {ride.seriesLabel || 'Recurring series'} ({ride.seriesId})
                  </Link>
                ) : (
                  'One-off journey'
                )}
              </dd>
            </div>
          </dl>

          <ul className="rd__stops" aria-label="Planned stops">
            {(ride.stops || []).map((s) => (
              <li className="rd__stop" key={s.id}>
                <span>
                  <strong>{s.order}. {s.name}</strong>
                  {s.durationMin > 0 && <span className="rd__hint" style={{ marginLeft: 6 }}>({s.durationMin} min stop)</span>}
                </span>
                <span>{formatDateTime(s.eta)}</span>
              </li>
            ))}
          </ul>
        </article>

        {/* ---------- Seats by Segment ---------- */}
        <article className="card rd__card rd__col-8">
          <h2>Seats by segment</h2>
          <div className="rd__table-wrap">
            <table className="rd__table">
              <thead>
                <tr>
                  <th>Segment</th>
                  <th>Total seats</th>
                  <th>Booked seats</th>
                  <th>Free seats</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {(ride.segmentSeats || []).map((seg) => (
                  <tr key={seg.segmentId} className={seg.overbooked ? 'rd__row--danger' : undefined}>
                    <td>{seg.from} → {seg.to}</td>
                    <td>{seg.totalSeats}</td>
                    <td>{seg.bookedSeats}</td>
                    <td>{seg.freeSeats}</td>
                    <td>{seg.overbooked ? 'Overbooked!' : 'OK'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        {/* ---------- Pricing & Sample Fares ---------- */}
        <article className="card rd__card rd__col-4">
          <h2>Pricing (BR-13)</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Full route / seat</dt>
              <dd><strong>{formatRs(ride.pricePerSeat)}</strong></dd>
            </div>
            <div className="rd__field">
              <dt>Recommended range</dt>
              <dd>
                {formatRs(ride.recommendedRange?.min)} – {formatRs(ride.recommendedRange?.max)}
              </dd>
            </div>
          </dl>
          <div className="rd__table-wrap" style={{ marginTop: 12 }}>
            <table className="rd__table">
              <thead>
                <tr>
                  <th>Common segment</th>
                  <th>Dist.</th>
                  <th>Est. fare (nearest Rs. 10)</th>
                </tr>
              </thead>
              <tbody>
                {(ride.sampleFares || []).map((f, idx) => (
                  <tr key={idx}>
                    <td>{f.from} → {f.to}</td>
                    <td>{f.distanceKm} km</td>
                    <td>{formatRs(f.fare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        {/* ---------- Rules Applied & Vehicle Card ---------- */}
        <article className="card rd__card rd__col-6">
          <h2>Rules applied</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Preference</dt>
              <dd>{PREF_LABELS[ride.preference] || ride.preference}</dd>
            </div>
            <div className="rd__field">
              <dt>Booking modes</dt>
              <dd>
                <div className="rd__pills">
                  {(ride.modes || []).map((m) => (
                    <span className="rd__pill" key={m}>{MODE_LABELS[m] || m}</span>
                  ))}
                </div>
              </dd>
            </div>
            <div className="rd__field">
              <dt>Entire ride booking</dt>
              <dd>{ride.entireRideAllowed ? 'Allowed' : 'Not allowed'}</dd>
            </div>
          </dl>
        </article>

        <article className="card rd__card rd__col-6">
          <h2>Vehicle</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Plate number</dt>
              <dd><strong>{ride.vehicle?.plate}</strong></dd>
            </div>
            <div className="rd__field">
              <dt>Vehicle</dt>
              <dd>{ride.vehicle?.make} · {ride.vehicle?.colour} ({ride.vehicle?.type?.toUpperCase()})</dd>
            </div>
            <div className="rd__field">
              <dt>Capacity & features</dt>
              <dd>{ride.vehicle?.seats} seats · {ride.vehicle?.ac ? 'A/C' : 'Non-A/C'} · {ride.vehicle?.luggage}</dd>
            </div>
          </dl>
        </article>

        {/* ---------- Bookings Table ---------- */}
        <article className="card rd__card rd__col-12">
          <h2>Bookings ({(ride.bookings || []).length})</h2>
          {(ride.bookings || []).length === 0 ? (
            <p className="rd__hint">No bookings have been placed on this ride.</p>
          ) : (
            <div className="rd__table-wrap">
              <table className="rd__table">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Passenger</th>
                    <th>Pickup → Drop-off</th>
                    <th>Seats</th>
                    <th>Fare</th>
                    <th>Mode</th>
                    <th>Status</th>
                    <th>Requested at</th>
                    <th>Expires at</th>
                  </tr>
                </thead>
                <tbody>
                  {ride.bookings.map((b) => (
                    <tr key={b.id}>
                      <td><Link to={`/bookings?q=${b.id}`}>{b.id}</Link></td>
                      <td>{b.passenger?.name}</td>
                      <td>{b.pickup} → {b.dropoff}</td>
                      <td>{b.seats}</td>
                      <td>{formatRs(b.fareTotal)}</td>
                      <td>{MODE_LABELS[b.mode] || b.mode}</td>
                      <td><StatusChip entity="booking" status={b.status} /></td>
                      <td>{formatDateTime(b.requestedAt)}</td>
                      <td>{b.expiresAt ? formatDateTime(b.expiresAt) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {/* ---------- Status Timeline ---------- */}
        <article className="card rd__card rd__col-6">
          <h2>Status timeline</h2>
          <Timeline items={ride.timeline || []} />
        </article>

        {/* ---------- Tracking Summary & Linked Records ---------- */}
        <article className="card rd__card rd__col-6">
          <h2>Tracking summary</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Location updates</dt>
              <dd>{ride.tracking?.updatesCount ?? 0}</dd>
            </div>
            <div className="rd__field">
              <dt>Last update</dt>
              <dd>{ride.tracking?.lastUpdateAt ? formatDateTime(ride.tracking.lastUpdateAt) : 'No updates yet'}</dd>
            </div>
            <div className="rd__field">
              <dt>Gaps &gt; 60 s</dt>
              <dd>
                {ride.tracking?.gapOver60s
                  ? `Yes (latest gap: ${ride.tracking.lastGapSeconds} s)`
                  : 'None detected'}
              </dd>
            </div>
          </dl>
          <p className="rd__hint">
            Raw GPS breadcrumbs are hidden by privacy rules and accessible only through Break-glass in Live monitoring.
          </p>

          <h2 style={{ marginTop: 20 }}>Linked ratings, reports & notifications</h2>
          <dl className="rd__fields">
            <div className="rd__field">
              <dt>Ratings</dt>
              <dd>
                {(ride.linkedRatings || []).length === 0
                  ? 'None'
                  : ride.linkedRatings.map((rt) => `${rt.id}: ★${rt.score} (${rt.from})`).join(', ')}
              </dd>
            </div>
            <div className="rd__field">
              <dt>Reports</dt>
              <dd>
                {(ride.linkedReports || []).length === 0
                  ? 'None'
                  : ride.linkedReports.map((rp) => (
                      <Link key={rp.id} to={`/reports/${rp.id}`}>{rp.id} ({rp.category})</Link>
                    ))}
              </dd>
            </div>
            <div className="rd__field">
              <dt>Notifications</dt>
              <dd>
                {(ride.linkedNotifications || []).length === 0
                  ? 'None'
                  : ride.linkedNotifications.map((n) => `${n.event} (${n.channel})`).join(', ')}
              </dd>
            </div>
          </dl>
        </article>
      </div>

      <ConfirmDialog
        open={dialog === 'cancel'}
        title={`Cancel ride ${ride.id}`}
        message="All accepted passengers will be notified (FR-41) and this action will be recorded in the audit log."
        confirmLabel="Cancel ride"
        danger
        requireReason
        reasonOptions={CANCEL_REASONS}
        onConfirm={onConfirmAction}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog === 'flag'}
        title={`Flag ride ${ride.id} for review`}
        message="This marks the ride for operations or safety review."
        confirmLabel="Flag ride"
        requireReason
        reasonOptions={FLAG_REASONS}
        onConfirm={onConfirmAction}
        onCancel={() => setDialog(null)}
      />
    </section>
  );
}
