/*
  P10 RIDES PAGE (route /rides)
  Purpose: monitor every published journey (UC-10).
*/

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, Car, Flag, Radio, ShieldAlert, Users, Zap } from 'lucide-react';
import {
  ConfirmDialog, DataTable, FilterBar, StatusChip, Tabs, toQuery, useToast,
} from '../../shared/components';
import useListQuery from '../../shared/hooks/useListQuery.js';
import useListUrlState from '../../shared/hooks/useListUrlState.js';
import { useAuth } from '../../app/AuthContext.jsx';
import { formatDateTime, formatRs } from '../../shared/utils/format.js';
import { api } from '../../shared/api/client.js';
import './rides.css';

const TABS = [
  { key: 'published', label: 'Published' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'draft', label: 'Drafts' },
  { key: 'all', label: 'All' },
];

const FILTER_FIELDS = [
  { key: 'date', label: 'Departure date', type: 'daterange' },
  { key: 'fromCity', label: 'From city', type: 'text' },
  { key: 'toCity', label: 'To city', type: 'text' },
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    options: [
      { value: 'published', label: 'Published' },
      { value: 'in_progress', label: 'In Progress' },
      { value: 'completed', label: 'Completed' },
      { value: 'cancelled', label: 'Cancelled' },
      { value: 'draft', label: 'Draft' },
    ],
  },
  {
    key: 'bookingMode',
    label: 'Booking mode',
    type: 'select',
    options: [
      { value: 'advance', label: 'Advance Booking' },
      { value: 'instant_join', label: 'Instant Join' },
      { value: 'both', label: 'Advance & Instant Join' },
    ],
  },
  {
    key: 'preference',
    label: 'Passenger preference',
    type: 'select',
    options: [
      { value: 'anyone', label: 'Anyone' },
      { value: 'women_only', label: 'Women only' },
      { value: 'men_only', label: 'Men only' },
    ],
  },
  { key: 'price', label: 'Price per seat (Rs.)', type: 'range', min: 0 },
  { key: 'seats', label: 'Total seats', type: 'range', min: 1, max: 12 },
  { key: 'hasBookings', label: 'Has bookings', type: 'boolean' },
  { key: 'isSeries', label: 'Return / repeated series', type: 'boolean' },
  {
    key: 'vehicleType',
    label: 'Vehicle type',
    type: 'select',
    options: [
      { value: 'car', label: 'Car' },
      { value: 'van', label: 'Van' },
      { value: 'suv', label: 'SUV' },
    ],
  },
  { key: 'flagged', label: 'Flagged for review', type: 'boolean' },
];

const CANCEL_REASONS = [
  'Safety or compliance concern',
  'Driver requested emergency cancellation',
  'Duplicate or invalid route listing',
  'Suspected policy violation',
];

const FLAG_REASONS = [
  'Unusual fare compared to recommended range',
  'Multiple passenger complaints on route',
  'Repeated schedule changes',
  'Needs manual operations check',
];

const PREF_LABEL = {
  anyone: 'Anyone',
  women_only: 'Women only',
  men_only: 'Men only',
};

const MODE_INFO = {
  advance: { label: 'Advance', Icon: CalendarClock },
  instant_join: { label: 'Instant', Icon: Zap },
  entire_ride: { label: 'Entire', Icon: Car },
};

export default function RidesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { can } = useAuth();

  const canManage = can('rides_bookings', 'full');
  const canOpenDriver = can('users', 'view');

  const { tab, search, filters, setTab, setSearch, setFilters } = useListUrlState(FILTER_FIELDS, {
    defaultTab: 'all',
  });

  const list = useListQuery('/admin/rides', {
    params: { tab: tab === 'all' ? undefined : tab, ...toQuery(FILTER_FIELDS, filters) },
    search,
    initialSort: { key: 'departureAt', dir: 'desc' },
    refreshMs: 30000,
  });

  const [dialog, setDialog] = useState(null); // { type: 'cancel' | 'flag', ride }
  const [busy, setBusy] = useState(false);

  async function handleConfirm(reason) {
    if (!dialog || busy) return;
    const { type, ride } = dialog;
    setDialog(null);
    setBusy(true);
    try {
      if (type === 'cancel') {
        await api.post(`/admin/rides/${ride.id}/cancel`, { reason });
        toast.success(`Ride ${ride.id} cancelled and accepted passengers notified.`);
      } else {
        await api.post(`/admin/rides/${ride.id}/flag`, { reason });
        toast.success(`Ride ${ride.id} flagged for review.`);
      }
      list.refresh();
    } catch (err) {
      toast.error(err.message || 'Action could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: 'id',
      header: 'Ride ID',
      sortable: true,
      render: (r) => (
        <span className="rides__id">
          {r.id}
          {r.flagged && (
            <span className="rides__flag" title="Flagged for review">
              <Flag size={10} aria-hidden="true" /> Flagged
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'driver',
      header: 'Driver',
      sortable: true,
      render: (r) => (
        <span className="rides__driver">
          <span className="rides__avatar" aria-hidden="true">
            {(r.driver?.name || '?').charAt(0).toUpperCase()}
          </span>
          <span>
            <strong>{r.driver?.name || '–'}</strong>
            <span className="rides__sub">★ {Number(r.driver?.rating || 0).toFixed(1)}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'from',
      header: 'Route',
      sortable: true,
      render: (r) => (
        <div>
          <span className="rides__route">{r.from} → {r.to}</span>
          <span className="rides__sub">
            {r.stopCount} stops{r.isSeries ? ' · Series' : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'departureAt',
      header: 'Departure',
      sortable: true,
      render: (r) => formatDateTime(r.departureAt),
    },
    {
      key: 'seatsBooked',
      header: 'Seats',
      sortable: true,
      render: (r) => {
        const pct = r.seatsTotal > 0 ? Math.min(100, Math.round((r.seatsBooked / r.seatsTotal) * 100)) : 0;
        return (
          <div className="rides__seats">
            <span>{r.seatsBooked} / {r.seatsTotal}</span>
            <div className="rides__bar" aria-hidden="true">
              <div
                className={`rides__bar-fill ${pct >= 100 ? 'rides__bar-fill--full' : ''}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'pricePerSeat',
      header: 'Price / seat',
      sortable: true,
      render: (r) => formatRs(r.pricePerSeat),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (r) => <StatusChip entity="ride" status={r.status} />,
    },
    {
      key: 'modes',
      header: 'Modes',
      render: (r) => (
        <span className="rides__badges">
          {(r.modes || []).map((m) => {
            const info = MODE_INFO[m];
            const Icon = info?.Icon;
            return (
              <span className="rides__pill" key={m}>
                {Icon && <Icon size={11} aria-hidden="true" />}
                {info?.label || m}
              </span>
            );
          })}
        </span>
      ),
    },
    {
      key: 'preference',
      header: 'Preference',
      render: (r) => {
        const cls =
          r.preference === 'women_only'
            ? 'rides__pill rides__pill--women'
            : r.preference === 'men_only'
              ? 'rides__pill rides__pill--men'
              : 'rides__pill';
        return (
          <span className={cls}>
            <Users size={11} aria-hidden="true" />
            {PREF_LABEL[r.preference] || r.preference}
          </span>
        );
      },
    },
    {
      key: 'bookingsCount',
      header: 'Bookings',
      sortable: true,
    },
    {
      key: 'createdAt',
      header: 'Created',
      sortable: true,
      render: (r) => formatDateTime(r.createdAt),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const cancellable = canManage && (r.status === 'published' || r.status === 'in_progress');
        return (
          <div className="rides__actions">
            <Link className="btn rides__btn-sm" to={`/rides/${r.id}`}>View</Link>
            {r.status === 'in_progress' && (
              <Link className="btn rides__btn-sm" to={`/live?rideId=${r.id}`} title="Open on live map">
                <Radio size={12} aria-hidden="true" /> Live
              </Link>
            )}
            {cancellable && (
              <button
                type="button"
                className="btn btn--danger rides__btn-sm"
                disabled={busy}
                onClick={() => setDialog({ type: 'cancel', ride: r })}
              >
                Cancel
              </button>
            )}
            {canManage && !r.flagged && (
              <button
                type="button"
                className="btn rides__btn-sm"
                disabled={busy}
                onClick={() => setDialog({ type: 'flag', ride: r })}
                title="Flag for review"
              >
                <ShieldAlert size={12} aria-hidden="true" /> Flag
              </button>
            )}
            {canOpenDriver && r.driver?.id && (
              <Link className="btn rides__btn-sm" to={`/users/${r.driver.id}`}>Driver</Link>
            )}
          </div>
        );
      },
    },
  ];

  const tabsWithCounts = TABS.map((t) => ({ ...t, count: list.counts[t.key] }));
  const narrowed = Boolean(search) || Object.keys(filters).length > 0;

  return (
    <section className="rides">
      <header className="rides__head">
        <div>
          <h1>Rides</h1>
          <p className="rides__sub">
            Monitor published journeys, seat occupancy and modes. Ride route, schedule and price are read-only.
          </p>
        </div>
      </header>

      <Tabs tabs={tabsWithCounts} active={tab} onChange={setTab} />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchLabel="Search rides"
        searchPlaceholder="Search by ride ID, driver name or route"
        fields={FILTER_FIELDS}
        values={filters}
        onChange={setFilters}
      />

      <DataTable
        {...list.tableProps}
        columns={columns}
        emptyTitle="No rides match these filters"
        emptyHint={narrowed ? 'Try clearing some filters or changing the tab.' : 'No journeys have been published yet.'}
        emptyAction={
          narrowed
            ? { label: 'Clear filters', onClick: () => { setFilters({}); setSearch(''); setTab('all'); } }
            : undefined
        }
        onRowClick={(r) => navigate(`/rides/${r.id}`)}
      />

      <ConfirmDialog
        open={dialog?.type === 'cancel'}
        title={`Cancel ride ${dialog?.ride?.id ?? ''}`}
        message="Only Published or In Progress rides can be cancelled. All accepted passengers will be notified and this action will be recorded in the audit log."
        confirmLabel="Cancel ride"
        danger
        requireReason
        reasonOptions={CANCEL_REASONS}
        onConfirm={handleConfirm}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.type === 'flag'}
        title={`Flag ride ${dialog?.ride?.id ?? ''} for review`}
        message="Flagging marks this ride for operations/safety review and records an audit entry."
        confirmLabel="Flag ride"
        requireReason
        reasonOptions={FLAG_REASONS}
        onConfirm={handleConfirm}
        onCancel={() => setDialog(null)}
      />
    </section>
  );
}
