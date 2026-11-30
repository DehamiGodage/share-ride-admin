/*
  P04 USERS PAGE (route /users)

  Shows every mobile-app user in a table, with:
    - tabs (All, Passengers, Drivers, Suspended, New) and a count on each tab
    - a search box (part of a name, or a FULL email / mobile)
    - filters in a panel: status, gender, joined date range ("Apply filters" button)
    - sorting (click the User or Joined column header), paging and rows per page
    - click a row to open that user's detail page (P05, /users/:id)

  Where the data comes from:  GET /admin/users   (backend: modules/users/users.routes.js)

  Built with the team's shared list tools, so every list page behaves the same:
    - useListUrlState (shared/hooks) keeps the tab, search and filters in the address bar,
      e.g. /users?tab=suspended&status=active. So refresh keeps the view, Back undoes the last
      tab or filter change, and an admin can share a link to the same view.
      PRIVACY: searches that look like an email or phone number are NOT put in the address bar
      (so they don't end up in browser history or shared links).
    - useListQuery (shared/hooks) loads the data, handles paging, sorting, refresh and
      ignores old answers that arrive late
    - FilterBar (shared/components) draws the search box, the filter panel and the filter chips
    - toQuery turns the filters into the API's names (joined -> joinedFrom / joinedTo)

  PRIVACY: the backend already masks email and mobile (n***@example.com, +94 79 *** 0000).
  This page only shows what it receives; it never has the full values. Search matches email
  and mobile only in full, so masked values can't be uncovered by typing parts of them.
*/

// useNavigate = go to another page (used when a row is clicked)
import { useNavigate } from 'react-router-dom';
// Shared components and helpers made by Member 1
import { DataTable, FilterBar, StatusChip, Tabs, toQuery } from '../../shared/components';
import useListQuery from '../../shared/hooks/useListQuery.js';
import useListUrlState from '../../shared/hooks/useListUrlState.js';
// Date formatting in Sri Lanka time (Asia/Colombo)
import { formatDate } from '../../shared/utils/format.js';
// Small styles for this page only
import './users.css';

// The tabs on top of the table. "key" must match the backend's tab names.
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'passengers', label: 'Passengers' },
  { key: 'drivers', label: 'Drivers' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'new', label: 'New (7 days)' },
];

/*
  The filters in the FilterBar panel.
  Defined OUTSIDE the component on purpose: useListUrlState needs the same object every time.
  "joined" is a date range: toQuery sends it to the API as joinedFrom and joinedTo, the names
  the backend expects. The panel itself stops a From date that is after the To date.
*/
const FILTER_FIELDS = [
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'suspended', label: 'Suspended' },
    ],
  },
  {
    key: 'gender',
    label: 'Gender',
    type: 'select',
    options: [
      { value: 'male', label: 'Male' },
      { value: 'female', label: 'Female' },
      { value: 'prefer_not_to_say', label: 'Prefer not to say' },
    ],
  },
  { key: 'joined', label: 'Joined', type: 'daterange' },
];

// Shows a round badge with the first letter of the name (the fake users have no photo).
// alt="" because the name is already written next to it (screen readers don't read it twice).
function Avatar({ name, photoUrl }) {
  if (photoUrl) return <img className="users__avatar" src={photoUrl} alt="" />;
  return (
    <span className="users__avatar" aria-hidden="true">
      {(name || '?').charAt(0).toUpperCase()}
    </span>
  );
}

// Turns 'prefer_not_to_say' into 'Prefer not to say' for display
const pretty = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '–');

// The table columns. "render" decides what a cell shows; without it the table shows row[key].
const COLUMNS = [
  {
    key: 'name',
    header: 'User',
    sortable: true,
    render: (u) => (
      <span className="users__who">
        <Avatar name={u.name} photoUrl={u.photoUrl} />
        <span>
          <strong>{u.name}</strong>
          <span className="users__sub">{u.authProvider === 'google' ? 'Google sign-in' : 'Email sign-in'}</span>
        </span>
      </span>
    ),
  },
  // Already masked by the backend
  { key: 'email', header: 'Email', render: (u) => <span className="users__mono">{u.email}</span> },
  { key: 'mobile', header: 'Mobile', render: (u) => <span className="users__mono">{u.mobile}</span> },
  { key: 'roles', header: 'Role', render: (u) => (u.roles || []).map(pretty).join(', ') },
  {
    key: 'status',
    header: 'Status',
    render: (u) => (
      <span className="users__status">
        <StatusChip entity="user" status={u.status} />
        {/* Show the end date for temporary suspensions */}
        {u.status === 'suspended' && (
          <span className="users__sub">
            {u.suspendedUntil ? `until ${formatDate(u.suspendedUntil)}` : 'permanent'}
          </span>
        )}
      </span>
    ),
  },
  {
    key: 'emailVerified',
    header: 'Email verified',
    // Words as well as symbols, so the meaning doesn't depend on colour or icons alone
    render: (u) => (u.emailVerified ? '✓ Yes' : '✕ No'),
  },
  { key: 'joinedAt', header: 'Joined', sortable: true, render: (u) => formatDate(u.joinedAt) },
];

export default function UsersPage() {
  const navigate = useNavigate();

  // What the admin has chosen, read from and written to the address bar.
  // Changing any of these makes useListQuery load again (from page 1).
  //   tab      'all' | 'passengers' | 'drivers' | 'suspended' | 'new'
  //   search   the search box text
  //   filters  only the filters that are set, e.g. { status: 'active', joined: { from: '2026-10-01' } }
  const { tab, search, filters, setTab, setSearch, setFilters } = useListUrlState(FILTER_FIELDS, {
    defaultTab: 'all', // "All" is left out of the address, so /users stays short
  });

  /*
    Loads GET /admin/users and keeps paging, sorting and refresh in one place.
    It sends: ?tab=...&status=...&joinedFrom=...&q=...&page=...&limit=...&sort=joinedAt:desc
    "tab" is left out for All, so the URL stays short.
  */
  const list = useListQuery('/admin/users', {
    params: { tab: tab === 'all' ? undefined : tab, ...toQuery(FILTER_FIELDS, filters) },
    search,
    initialSort: { key: 'joinedAt', dir: 'desc' }, // newest first
  });

  // Tabs with their counts from the backend (meta.counts). No count until the first load finishes.
  const tabsWithCounts = TABS.map((t) => ({ ...t, count: list.counts[t.key] }));

  // Different empty-table hint when search or filters are active
  const narrowed = Boolean(search) || Object.keys(filters).length > 0;

  return (
    <section className="users">
      <header className="users__head">
        <div>
          <h1>Users</h1>
          <p className="users__sub">Passengers and drivers registered in the mobile app. Contact details are masked.</p>
        </div>
      </header>

      <Tabs tabs={tabsWithCounts} active={tab} onChange={setTab} />

      {/* Search box, Filters button + panel, and the chips for active filters (all from FilterBar).
          The placeholder tells admins that email and mobile must be typed in full. */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchLabel="Search users"
        searchPlaceholder="Name, or full email / mobile"
        fields={FILTER_FIELDS}
        values={filters}
        onChange={setFilters}
      />

      <DataTable
        {...list.tableProps} // rows, loading, error, paging, sorting, refresh from useListQuery
        columns={COLUMNS}
        emptyTitle="No users found"
        emptyHint={narrowed ? 'Try a different search or clear the filters.' : undefined}
        // Open the user's detail page (P05)
        onRowClick={(u) => navigate(`/users/${u.id}`)}
      />
    </section>
  );
}