/*
  P04 USERS PAGE (route /users)

  Shows every mobile-app user in a table, with:
    - tabs (All, Passengers, Drivers, Suspended, New) and a count on each tab
    - a search box (name, email or mobile)
    - filters (status, gender, joined from / to)
    - sorting (click the Name or Joined column header), paging and rows per page
    - click a row to open that user's detail page (P05, /users/:id)

  Where the data comes from:  GET /admin/users   (backend: modules/users/users.routes.js)

  PRIVACY: the backend already masks email and mobile (n***@example.com, +94 79 *** 0000).
  This page only shows what it receives; it never has the full values.

  Everything the admin chooses (tab, search, filters, sort, page) is stored in the URL,
  e.g. /users?tab=suspended&q=perera&page=2. So the browser's Back button works, a refresh
  keeps the same view, and an admin can share the link with a colleague.
*/

// React hooks: useState = remember a value, useEffect = run code after showing the page
import { useEffect, useState } from 'react';
// useNavigate = go to another page, useSearchParams = read/write the ?a=b part of the URL
import { useNavigate, useSearchParams } from 'react-router-dom';
// The shared API helper (adds the sign-in token and turns errors into ApiError)
import { api } from '../../shared/api/client.js';
// Shared components made by Member 1, used so every page looks the same
import { DataTable, FilterBar, StatusChip, Tabs } from '../../shared/components';
// Date formatting in Sri Lanka time (Asia/Colombo)
import { formatDate, formatDateTime } from '../../shared/utils/format.js';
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

// The filter boxes above the table. FilterBar draws them and shows "chips" for active filters.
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
  { key: 'joinedFrom', label: 'Joined from', type: 'date' },
  { key: 'joinedTo', label: 'Joined to', type: 'date' },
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

/*
  Search box with "debounce": the search is sent only after the admin stops typing for
  400 ms, so we don't call the server on every key press.

  The page gives it key={q}. When the search in the URL changes some other way (for example
  the Back button), React creates a fresh SearchBox that starts with the new text.
*/
function SearchBox({ initial, onSearch }) {
  const [text, setText] = useState(initial);

  useEffect(() => {
    if (text.trim() === initial) return undefined; // nothing new to search
    const timer = setTimeout(() => onSearch(text.trim()), 400);
    return () => clearTimeout(timer); // typed again within 400 ms: restart the timer
  }, [text, initial, onSearch]);

  return (
    <label className="users__search">
      <span className="users__label">Search</span>
      {/* type="search" gives a clear (x) button in most browsers.
          PRIVACY: the backend matches email and mobile only in FULL (they are masked on screen),
          so the hint tells admins to type the whole value. Names can be partly typed. */}
      <input
        type="search"
        placeholder="Name, or full email / mobile"
        value={text}
        maxLength={100}
        onChange={(e) => setText(e.target.value)}
      />
    </label>
  );
}

export default function UsersPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  // ---------- Read the current view from the URL (with defaults) ----------
  const tab = params.get('tab') || 'all';
  const page = Number(params.get('page')) || 1;
  const limit = Number(params.get('limit')) || 25;
  const sortParam = params.get('sort') || 'joinedAt:desc'; // newest first by default
  const q = params.get('q') || '';
  // The filter values as an object, e.g. { status: 'active', gender: '', ... }
  const filters = Object.fromEntries(FILTER_FIELDS.map((f) => [f.key, params.get(f.key) || '']));
  // DataTable wants the sort as { key, dir }, the URL keeps it as "key:dir"
  const [sortKey, sortDir] = sortParam.split(':');

  // ---------- Loading the data ----------
  // "reloads" goes up by 1 when the admin clicks Refresh or Retry, to load again.
  const [reloads, setReloads] = useState(0);
  // A text that is different for every distinct request (URL view + reload number).
  const requestKey = `${params.toString()}#${reloads}`;
  // The last answer from the server, remembered together with the request it belongs to.
  const [result, setResult] = useState({ key: null, rows: [], meta: null, error: null });
  // Still loading = the answer we have is not for the current request yet.
  const loading = result.key !== requestKey;

  // Ask the backend whenever the request changes (new tab, search, filter, page, refresh...)
  useEffect(() => {
    let stale = false; // set to true if a newer request starts before this one answers

    // api.get adds these as ?tab=...&page=... (empty values are left out automatically)
    api
      .get('/admin/users', {
        tab,
        page,
        limit,
        sort: sortParam,
        q,
        ...Object.fromEntries(FILTER_FIELDS.map((f) => [f.key, params.get(f.key) || ''])),
      })
      .then((res) => {
        if (!stale) setResult({ key: requestKey, rows: res.data, meta: res.meta, error: null });
      })
      .catch((err) => {
        // err.message comes from the backend's standard error format
        if (!stale) setResult({ key: requestKey, rows: [], meta: null, error: err.message });
      });

    // Runs when the request changes again: ignore this (now old) answer when it arrives,
    // so a slow old answer can never replace a newer one.
    return () => {
      stale = true;
    };
  }, [requestKey, tab, page, limit, sortParam, q, params]);

  const reload = () => setReloads((n) => n + 1);
  const { rows, meta, error } = result;

  // Changes some values in the URL. Any change except paging sends the admin back to page 1,
  // because page 3 of the old results may not exist in the new results.
  function updateParams(changes, { keepPage = false } = {}) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      Object.entries(changes).forEach(([k, v]) => {
        if (v === '' || v === null || v === undefined) next.delete(k);
        else next.set(k, String(v));
      });
      if (!keepPage) next.delete('page');
      return next;
    });
  }

  // ---------- Table columns ----------
  // "render" decides what a cell shows. Without render, the table shows row[key] as text.
  const columns = [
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
    { key: 'roles', header: 'Role', render: (u) => u.roles.map(pretty).join(', ') },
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

  // Tabs with their counts from the backend (no count shown until the first load finishes)
  const tabsWithCounts = TABS.map((t) => ({ ...t, count: meta?.counts?.[t.key] }));

  return (
    <section className="users">
      <header className="users__head">
        <div>
          <h1>Users</h1>
          <p className="users__sub">Passengers and drivers registered in the mobile app. Contact details are masked.</p>
        </div>
      </header>

      <Tabs tabs={tabsWithCounts} active={tab} onChange={(key) => updateParams({ tab: key === 'all' ? '' : key })} />

      <SearchBox key={q} initial={q} onSearch={(text) => updateParams({ q: text })} />

      <FilterBar fields={FILTER_FIELDS} values={filters} onChange={(values) => updateParams(values)} />

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        // Empty state: different hint when filters or search are active
        emptyTitle="No users found"
        emptyHint={q || Object.values(filters).some(Boolean) ? 'Try a different search or clear the filters.' : undefined}
        // Sorting
        sort={{ key: sortKey, dir: sortDir }}
        onSortChange={({ key, dir }) => updateParams({ sort: `${key}:${dir}` })}
        // Paging
        page={page}
        pageSize={limit}
        total={meta?.total || 0}
        onPageChange={(p) => updateParams({ page: p }, { keepPage: true })}
        onPageSizeChange={(n) => updateParams({ limit: n })}
        // Open the user's detail page (P05)
        onRowClick={(u) => navigate(`/users/${u.id}`)}
        // "Updated 29 Nov 2026, 00:47" + Refresh button
        updatedLabel={meta?.updatedAt ? `Updated ${formatDateTime(meta.updatedAt)}` : ''}
        onRefresh={reload}
      />
    </section>
  );
}