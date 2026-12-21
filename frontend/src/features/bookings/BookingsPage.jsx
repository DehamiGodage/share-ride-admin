/*
  P12 BOOKINGS PAGE (route /bookings)
  Purpose: follow requests from first tap to completion (UC-03, UC-04, UC-05, UC-12).
*/

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import {
  ConfirmDialog, DataTable, Drawer, ErrorState, FilterBar, LoadingSkeleton, StatusChip, Tabs, Timeline, toQuery, useToast,
} from '../../shared/components';
import useListQuery from '../../shared/hooks/useListQuery.js';
import useListUrlState from '../../shared/hooks/useListUrlState.js';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { formatDateTime, formatRs } from '../../shared/utils/format.js';
import './bookings.css';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'requested', label: 'Requested' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'picked_up', label: 'Picked up' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'expired', label: 'Expired' },
  { key: 'no_show', label: 'No-show' },
];

const FILTER_FIELDS = [
  {
    key: 'mode',
    label: 'Booking mode',
    type: 'select',
    options: [
      { value: 'advance', label: 'Advance Booking' },
      { value: 'instant_join', label: 'Instant Join' },
      { value: 'entire_ride', label: 'Entire ride' },
    ],
  },
  { key: 'date', label: 'Requested date', type: 'daterange' },
  { key: 'route', label: 'Route', type: 'text' },
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    options: [
      { value: 'requested', label: 'Requested' },
      { value: 'accepted', label: 'Accepted' },
      { value: 'picked_up', label: 'Picked up' },
      { value: 'completed', label: 'Completed' },
      { value: 'cancelled', label: 'Cancelled' },
      { value: 'expired', label: 'Expired' },
      { value: 'no_show', label: 'No-show' },
    ],
  },
  { key: 'driver', label: 'Driver name', type: 'text' },
  { key: 'passenger', label: 'Passenger name', type: 'text' },
  { key: 'seats', label: 'Seats', type: 'range', min: 1, max: 8 },
  { key: 'fare', label: 'Fare (Rs.)', type: 'range', min: 0 },
  {
    key: 'expiringWithinMinutes',
    label: 'Expiring within',
    type: 'select',
    options: [
      { value: '2', label: '2 minutes (Instant Join)' },
      { value: '10', label: '10 minutes' },
      { value: '30', label: '30 minutes' },
    ],
  },
  {
    key: 'cancelledBy',
    label: 'Cancelled by',
    type: 'select',
    options: [
      { value: 'passenger', label: 'Passenger' },
      { value: 'driver', label: 'Driver' },
      { value: 'system', label: 'System' },
      { value: 'admin', label: 'Admin' },
    ],
  },
];

const FORCE_CANCEL_REASONS = [
  'Ride safety or compliance intervention',
  'Duplicate or stuck request override',
  'Confirmed passenger emergency request',
  'System expiry error cleanup',
];

const MODE_LABELS = {
  advance: 'Advance Booking',
  instant_join: 'Instant Join',
  entire_ride: 'Entire ride',
};

function formatResponseTime(seconds) {
  if (seconds === null || seconds === undefined) return '–';
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m} m ${s} s` : `${m} m`;
}

function CountdownBadge({ expiresAt, status, nowMs }) {
  if (status !== 'requested' || !expiresAt) return '–';
  if (!nowMs) return formatDateTime(expiresAt);
  const diffSec = Math.round((Date.parse(expiresAt) - nowMs) / 1000);
  if (diffSec <= 0) {
    return <span className="bk__countdown bk__countdown--urgent">Overdue ({Math.abs(diffSec)} s)</span>;
  }
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  const urgent = diffSec <= 120;
  return (
    <span className={`bk__countdown ${urgent ? 'bk__countdown--urgent' : ''}`}>
      <Clock size={11} aria-hidden="true" />
      {m}:{String(s).padStart(2, '0')}
    </span>
  );
}

const pretty = (v) => (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ') : '–');

export default function BookingsPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canForceCancel = can('rides_bookings', 'full');

  const { tab, search, filters, setTab, setSearch, setFilters } = useListUrlState(FILTER_FIELDS, {
    defaultTab: 'all',
  });

  const list = useListQuery('/admin/bookings', {
    params: { tab: tab === 'all' ? undefined : tab, ...toQuery(FILTER_FIELDS, filters) },
    search,
    initialSort: { key: 'requestedAt', dir: 'desc' },
    refreshMs: 30000,
  });

  // Live 1-second tick for Instant Join / pending request countdowns
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const update = () => setNowMs(Date.now());
    const initTimer = setTimeout(update, 0);
    const interval = setInterval(update, 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  // Detail drawer state
  const [drawerId, setDrawerId] = useState(null);
  const [detail, setDetail] = useState({ id: null, data: null, loading: false, error: null });
  const [cancelTarget, setCancelTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  function openDrawer(bookingId) {
    setDrawerId(bookingId);
    setDetail({ id: bookingId, data: null, loading: true, error: null });
    api
      .get(`/admin/bookings/${bookingId}`)
      .then((res) => setDetail({ id: bookingId, data: res.data, loading: false, error: null }))
      .catch((err) => setDetail({ id: bookingId, data: null, loading: false, error: err }));
  }

  async function handleForceCancel(reason) {
    const target = cancelTarget;
    setCancelTarget(null);
    if (!target) return;
    setBusy(true);
    try {
      const res = await api.post(`/admin/bookings/${target.id}/force-cancel`, { reason });
      toast.success(`Booking ${target.id} force-cancelled.`);
      if (drawerId === target.id) {
        setDetail({ id: target.id, data: res.data, loading: false, error: null });
      }
      list.refresh();
    } catch (err) {
      toast.error(err.message || 'Could not force cancel booking.');
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'id',
      header: 'Booking ID',
      sortable: true,
      render: (b) => <span className="bk__mono">{b.id}</span>,
    },
    {
      key: 'rideId',
      header: 'Ride',
      sortable: true,
      render: (b) => <Link to={`/rides/${b.rideId}`}>{b.rideId}</Link>,
    },
    {
      key: 'passenger',
      header: 'Passenger',
      render: (b) => b.passenger?.name || '–',
    },
    {
      key: 'driver',
      header: 'Driver',
      render: (b) => b.driver?.name || '–',
    },
    {
      key: 'pickup',
      header: 'Pickup → Drop-off',
      render: (b) => `${b.pickup} → ${b.dropoff}`,
    },
    {
      key: 'seats',
      header: 'Seats',
      sortable: true,
    },
    {
      key: 'fareTotal',
      header: 'Fare',
      sortable: true,
      render: (b) => formatRs(b.fareTotal),
    },
    {
      key: 'mode',
      header: 'Mode',
      render: (b) => <span className="bk__mode">{MODE_LABELS[b.mode] || b.mode}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (b) => <StatusChip entity="booking" status={b.status} />,
    },
    {
      key: 'requestedAt',
      header: 'Requested at',
      sortable: true,
      render: (b) => formatDateTime(b.requestedAt),
    },
    {
      key: 'expiresAt',
      header: 'Expires in / at',
      render: (b) => <CountdownBadge expiresAt={b.expiresAt} status={b.status} nowMs={nowMs} />,
    },
    {
      key: 'driverResponseSeconds',
      header: 'Driver response',
      render: (b) => formatResponseTime(b.driverResponseSeconds),
    },
    {
      key: 'cancelledBy',
      header: 'Cancelled by',
      render: (b) => pretty(b.cancelledBy),
    },
  ];

  const tabsWithCounts = TABS.map((t) => ({ ...t, count: list.counts[t.key] }));
  const narrowed = Boolean(search) || Object.keys(filters).length > 0;
  const activeBooking = detail.data;
  const canForceCancelBooking =
    canForceCancel &&
    activeBooking &&
    !['completed', 'cancelled', 'expired', 'no_show'].includes(activeBooking.status);

  return (
    <section className="bk">
      <header className="bk__head">
        <div>
          <h1>Bookings</h1>
          <p className="bk__sub">
            Follow passenger requests from first tap to completion. Force cancel is the only admin override.
          </p>
        </div>
      </header>

      <Tabs tabs={tabsWithCounts} active={tab} onChange={setTab} />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchLabel="Search bookings"
        searchPlaceholder="Search booking ID, ride ID, passenger, driver or route"
        fields={FILTER_FIELDS}
        values={filters}
        onChange={setFilters}
      />

      <DataTable
        {...list.tableProps}
        columns={columns}
        emptyTitle="No bookings match these filters"
        emptyHint={narrowed ? 'Try clearing filters or selecting another status tab.' : undefined}
        emptyAction={
          narrowed
            ? { label: 'Clear filters', onClick: () => { setFilters({}); setSearch(''); setTab('all'); } }
            : undefined
        }
        onRowClick={(b) => openDrawer(b.id)}
      />

      {/* ---------- Booking Detail Drawer ---------- */}
      <Drawer
        open={Boolean(drawerId)}
        title={drawerId ? `Booking ${drawerId}` : 'Booking detail'}
        width={520}
        onClose={() => setDrawerId(null)}
        footer={
          activeBooking && (
            <>
              <Link className="btn" to={`/rides/${activeBooking.rideId}`}>Open ride {activeBooking.rideId}</Link>
              {canForceCancelBooking && (
                <button
                  type="button"
                  className="btn btn--danger"
                  disabled={busy}
                  onClick={() => setCancelTarget(activeBooking)}
                >
                  {busy ? 'Cancelling…' : 'Force cancel'}
                </button>
              )}
            </>
          )
        }
      >
        {detail.loading && <LoadingSkeleton lines={8} />}
        {detail.error && <ErrorState message={detail.error.message} onRetry={() => openDrawer(drawerId)} />}
        {!detail.loading && !detail.error && activeBooking && (
          <>
            <div className="bk__drawer-section">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <StatusChip entity="booking" status={activeBooking.status} />
                <span className="bk__mode">{MODE_LABELS[activeBooking.mode] || activeBooking.mode}</span>
                {activeBooking.pinConfirmed && <span className="bk__mode">Ride PIN confirmed</span>}
              </div>

              <dl className="bk__dl">
                <div className="bk__dl-row">
                  <dt>Ride</dt>
                  <dd><Link to={`/rides/${activeBooking.rideId}`}>{activeBooking.rideId}</Link> ({activeBooking.route})</dd>
                </div>
                <div className="bk__dl-row">
                  <dt>Passenger</dt>
                  <dd>{activeBooking.passenger?.name}</dd>
                </div>
                <div className="bk__dl-row">
                  <dt>Driver</dt>
                  <dd>{activeBooking.driver?.name}</dd>
                </div>
                <div className="bk__dl-row">
                  <dt>Journey</dt>
                  <dd>{activeBooking.pickup} → {activeBooking.dropoff} ({activeBooking.seats} seat{activeBooking.seats > 1 ? 's' : ''})</dd>
                </div>
                <div className="bk__dl-row">
                  <dt>Expires at</dt>
                  <dd><CountdownBadge expiresAt={activeBooking.expiresAt} status={activeBooking.status} nowMs={nowMs} /></dd>
                </div>
              </dl>
            </div>

            <div className="bk__drawer-section">
              <h3>Segments occupied</h3>
              <ul className="bk__segments">
                {(activeBooking.segments || []).map((seg, i) => (
                  <li key={i}>{seg}</li>
                ))}
              </ul>
            </div>

            <div className="bk__drawer-section">
              <h3>Fare calculation</h3>
              <div className="bk__formula">
                <div>
                  {formatRs(activeBooking.fareCalculation?.pricePerSeat)} × {activeBooking.fareCalculation?.passengerDistanceKm} km / {activeBooking.fareCalculation?.totalDistanceKm} km
                  {' = '}
                  <strong>{formatRs(activeBooking.farePerSeat)}</strong> per seat (rounded to nearest Rs. 10)
                </div>
                <div style={{ marginTop: 4 }}>
                  Total ({activeBooking.seats} seat{activeBooking.seats > 1 ? 's' : ''}): <strong>{formatRs(activeBooking.fareTotal)}</strong>
                </div>
              </div>
            </div>

            {activeBooking.status === 'cancelled' && activeBooking.cancellationReason && (
              <div className="bk__drawer-section">
                <h3>Cancellation reason ({pretty(activeBooking.cancelledBy)})</h3>
                <div className="bk__alert">{activeBooking.cancellationReason}</div>
              </div>
            )}

            <div className="bk__drawer-section">
              <h3>Status timeline</h3>
              <Timeline items={activeBooking.timeline || []} />
            </div>

            <div className="bk__drawer-section">
              <h3>Notifications sent</h3>
              {(activeBooking.notificationsSent || []).length === 0 ? (
                <p className="bk__sub">No notifications logged.</p>
              ) : (
                <ul className="bk__segments">
                  {activeBooking.notificationsSent.map((n) => (
                    <li key={n.id}>
                      <strong>{n.event}</strong> via {n.channel} · {n.status} · {formatDateTime(n.at)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Force cancel booking ${cancelTarget?.id ?? ''}`}
        message="Force cancel is the only admin override for a booking. This releases the occupied segments, queues notifications for the passenger and driver, and writes an audit entry."
        confirmLabel="Force cancel"
        danger
        requireReason
        reasonOptions={FORCE_CANCEL_REASONS}
        onConfirm={handleForceCancel}
        onCancel={() => setCancelTarget(null)}
      />
    </section>
  );
}
