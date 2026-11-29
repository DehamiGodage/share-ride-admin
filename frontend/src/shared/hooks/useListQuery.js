import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';

// "Updated 12 s ago"
function freshness(updatedAt, now) {
  if (!updatedAt) return '';
  const s = Math.max(0, Math.round((now - updatedAt) / 1000));
  if (s < 5) return 'Updated just now';
  if (s < 60) return `Updated ${s} s ago`;
  return `Updated ${Math.floor(s / 60)} min ago`;
}

/*
  One hook for every list page (users, rides, bookings, reports...).

    const list = useListQuery('/admin/users', {
      params: { tab, ...toQuery(FIELDS, filters) },   // tab and filters, already in API names
      search,                                         // goes out as ?q=
      initialSort: { key: 'joinedAt', dir: 'desc' },  // goes out as ?sort=joinedAt:desc
      refreshMs: 30000,                               // queues refresh by themselves every 30 s
    });

    <DataTable {...list.tableProps} columns={columns} />

  Also returned: rows, meta, counts (tab counts from meta.counts), loading, refreshing, error,
  page, setPage, limit, setLimit, sort, setSort, refresh, updatedLabel.

  The page goes back to 1 whenever the params, search, sort or limit change. Answers that arrive
  after a newer request was sent are ignored.
*/
export default function useListQuery(path, options = {}) {
  const { params, search = '', initialSort = null, initialLimit = 25, refreshMs = 0, enabled = true } = options;

  const [sort, setSort] = useState(initialSort);
  const [limit, setLimit] = useState(initialLimit);
  const [pageState, setPageState] = useState({ key: '', page: 1 });
  const [result, setResult] = useState({ rows: [], meta: null });
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0); // changing it asks for a new load

  // Everything that changes the query, as one string. A new key means page 1.
  const queryKey = JSON.stringify({ path, params: params || {}, search, sort, limit });
  const page = pageState.key === queryKey ? pageState.page : 1;
  const setPage = useCallback((p) => setPageState({ key: queryKey, page: p }), [queryKey]);

  const query = useMemo(() => {
    const k = JSON.parse(queryKey);
    return {
      path: k.path,
      params: {
        ...k.params,
        q: k.search || undefined,
        page,
        limit: k.limit,
        sort: k.sort ? `${k.sort.key}:${k.sort.dir}` : undefined,
      },
    };
  }, [queryKey, page]);

  // Load when the query changes, and again when refresh() or the timer asks for it
  useEffect(() => {
    if (!enabled) return undefined;
    let stale = false;
    // "attempt" above 0 after the first load means a refresh: keep the rows on screen
    const background = attempt > 0 && status === 'ready';

    (async () => {
      if (background) setRefreshing(true);
      else setStatus('loading');
      try {
        const body = await api.get(query.path, query.params);
        if (stale) return;
        setResult({ rows: body?.data ?? [], meta: body?.meta ?? null });
        setError(null);
        setStatus('ready');
        const t = Date.now();
        setUpdatedAt(t);
        setNow(t);
      } catch (err) {
        if (stale) return;
        setError(err);
        setStatus('error');
      } finally {
        if (!stale) setRefreshing(false);
      }
    })();

    return () => { stale = true; };
    // status is read only to choose between a first load and a background refresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, query, attempt]);

  const refresh = useCallback(() => setAttempt((n) => n + 1), []);

  // Auto refresh, only while the tab is visible
  useEffect(() => {
    if (!enabled || !refreshMs) return undefined;
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, refreshMs);
    return () => clearInterval(timer);
  }, [enabled, refreshMs, refresh]);

  // Keeps the "Updated N s ago" label moving
  useEffect(() => {
    if (!updatedAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [updatedAt]);

  const loading = status === 'loading' || (enabled && status === 'idle');
  const total = result.meta?.total ?? result.rows.length;
  const updatedLabel = freshness(updatedAt, now);

  const tableProps = {
    rows: result.rows,
    loading,
    error: error ? error.message : null,
    onRetry: refresh,
    page,
    pageSize: limit,
    total,
    onPageChange: setPage,
    onPageSizeChange: setLimit,
    sort,
    onSortChange: setSort,
    updatedLabel,
    onRefresh: refresh,
  };

  return {
    rows: result.rows,
    meta: result.meta,
    counts: result.meta?.counts || {},
    total,
    loading,
    refreshing,
    error,
    page, setPage,
    limit, setLimit,
    sort, setSort,
    refresh,
    updatedLabel,
    tableProps,
  };
}