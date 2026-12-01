/*
  ACCOUNT ACTIVITY TIMELINE (card on P05 User detail)

  Shows GET /admin/users/:id/activity, newest first:
    - admin actions on this user from the audit log: suspended, reactivated, contact details viewed,
      each with the admin's name and role, the reason, and the time
    - "Account created in the mobile app" at the bottom

  Not shown yet: sign-ins, rides and bookings. They live in the mobile backend and other modules,
  so the card says so instead of looking empty or incomplete.

  Props:
    userId      the user being viewed
    refreshKey  a number the page increases after a suspend, reactivate or reveal, so the new
                audit entry shows up straight away

  25 items load first. "Show older activity" loads the next 25 below them.
*/

import { useEffect, useState } from 'react';
import { api } from '../../shared/api/client.js';
import { ErrorState, LoadingSkeleton, Timeline } from '../../shared/components';
import { formatDate } from '../../shared/utils/format.js';

const PAGE_SIZE = 25;

// 'super_admin' -> 'Super admin'
const pretty = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '');

// One activity item from the API -> the shape the shared Timeline draws ({ id, title, by, at, note })
function toTimelineItem(e) {
  const notes = [];
  if (e.until) notes.push(`Until ${formatDate(e.until)}`);
  if (e.reason) notes.push(`Reason: ${e.reason}`);
  return {
    id: e.id,
    title: e.result === 'failure' ? `${e.label} (failed)` : e.label,
    // "Dev Admin (Super admin)" for admin actions; nothing for "Account created"
    by: e.by ? [e.by.name || 'Unknown admin', e.by.role && `(${pretty(e.by.role)})`].filter(Boolean).join(' ') : null,
    at: e.at,
    note: notes.join(' · ') || null,
  };
}

export default function UserActivity({ userId, refreshKey }) {
  // First page: loaded whenever the user or refreshKey changes.
  // Kept together with the request it belongs to (same pattern as the rest of P05), so an old
  // answer can never show on a different user's page. Still loading = answer is for another request.
  // "retries" goes up when the admin clicks Retry after an error, to load again
  const [retries, setRetries] = useState(0);
  const requestKey = `${userId}#${refreshKey}#${retries}`;
  const [first, setFirst] = useState({ key: null, items: [], total: 0, error: null });
  const loading = first.key !== requestKey;

  useEffect(() => {
    let stale = false;
    api
      .get(`/admin/users/${userId}/activity`, { page: 1, limit: PAGE_SIZE })
      .then((res) => {
        if (!stale) setFirst({ key: requestKey, items: res.data, total: res.meta.total, error: null });
      })
      .catch((err) => {
        if (!stale) setFirst({ key: requestKey, items: [], total: 0, error: err });
      });
    return () => {
      stale = true;
    };
  }, [userId, requestKey]);

  // Older pages, added by "Show older activity". Also tied to the request, so they reset with it.
  const [older, setOlder] = useState({ key: null, items: [], page: 1 });
  const [loadingMore, setLoadingMore] = useState(false);
  const olderItems = older.key === requestKey ? older.items : [];
  const pagesLoaded = older.key === requestKey ? older.page : 1;
  const items = [...first.items, ...olderItems];
  const hasMore = items.length < first.total;

  async function loadMore() {
    setLoadingMore(true);
    try {
      const next = pagesLoaded + 1;
      const res = await api.get(`/admin/users/${userId}/activity`, { page: next, limit: PAGE_SIZE });
      setOlder({ key: requestKey, items: [...olderItems, ...res.data], page: next });
    } catch {
      // Keep what is already shown; the button stays so the admin can try again
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <article className="card ud__card ud__activity">
      <h2>Account activity</h2>
      <p className="ud__hint">
        Admin actions on this account, newest first. Sign-ins, rides and bookings will appear here once
        those systems are connected.
      </p>

      {loading && <LoadingSkeleton lines={4} />}
      {!loading && first.error && (
        <ErrorState message={first.error.message} onRetry={() => setRetries((n) => n + 1)} />
      )}
      {!loading && !first.error && (
        <>
          <Timeline items={items.map(toTimelineItem)} />
          {hasMore && (
            <button type="button" className="btn" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Show older activity'}
            </button>
          )}
        </>
      )}
    </article>
  );
}
