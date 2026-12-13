/*
  P22 AUDIT LOG (route /audit)

  Accountability for every admin action. Read-only: there is no edit or delete anywhere on this page.

  Data: GET /admin/audit (list, filters, paging), GET /admin/audit/filters (drop-down values),
        POST /admin/audit/export (CSV, Super Admin only, and the export is itself logged).

  Who sees what (team permission matrix, area "audit_log"):
    Super Admin           every entry, every admin, plus Export CSV
    Operations, Safety    only their OWN actions (the backend enforces this; the admin filter is hidden)
    Analyst               no access
  The filters, page number and page size live in the address bar (?action=user.*&page=2), so a refresh or a
  shared link shows the same view. For example /audit?targetId=USR-1042 shows everything done to that user.
*/
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { ConfirmDialog, ErrorState, LoadingSkeleton, useToast } from '../../shared/components';
import { formatDateTime } from '../../shared/utils/format.js';
import {
  ACTION_LABELS, GROUP_LABELS, ROLE_LABELS, actionLabel, dayRange, describeEntry, groupOf, saveTextFile, targetLabel,
} from './auditLabels.js';
import EntryDrawer from './EntryDrawer.jsx';
import './audit.css';

const PAGE_SIZES = [25, 50, 100];
const FILTER_KEYS = ['adminId', 'action', 'targetType', 'targetId', 'result', 'from', 'to'];
const EMPTY_FILTERS = Object.fromEntries(FILTER_KEYS.map((k) => [k, '']));
const FALLBACK_TARGETS = ['user', 'driver_application', 'vehicle', 'ride', 'booking', 'report', 'setting'];

function readFilters(sp) {
  return Object.fromEntries(FILTER_KEYS.map((k) => [k, (sp.get(k) || '').slice(0, 200)]));
}

// The query string for the API (dates become Sri Lanka day boundaries)
function apiQuery(filters) {
  const { from, to } = dayRange(filters.from, filters.to);
  const q = { ...filters, from, to };
  const out = new URLSearchParams();
  FILTER_KEYS.forEach((k) => { if (q[k]) out.set(k, q[k]); });
  return out;
}

function ResultChip({ result }) {
  const ok = result === 'success';
  return <span className={`chip ${ok ? 'chip--green' : 'chip--red'}`}><span aria-hidden="true">{ok ? '✓' : '✕'}</span>{ok ? 'Success' : 'Failed'}</span>;
}

export default function AuditLogPage() {
  const { can } = useAuth();
  const toast = useToast();
  const canSeeAll = can('audit_log', 'full');
  const canExport = canSeeAll;

  const [sp, setSp] = useSearchParams();
  const applied = useMemo(() => readFilters(sp), [sp]);
  const page = Math.max(1, parseInt(sp.get('page'), 10) || 1);
  const limit = PAGE_SIZES.includes(parseInt(sp.get('limit'), 10)) ? parseInt(sp.get('limit'), 10) : 25;

  // The form holds what is typed; "Apply" copies it into the address bar.
  const [draft, setDraft] = useState(applied);
  const [formError, setFormError] = useState('');
  useEffect(() => { setDraft(applied); }, [applied]);

  const [options, setOptions] = useState({ actions: Object.keys(ACTION_LABELS), targetTypes: FALLBACK_TARGETS, admins: [] });
  const [state, setState] = useState({ status: 'loading', rows: [], meta: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState(null);
  const [confirmExport, setConfirmExport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const requestId = useRef(0);

  // Drop-down values: a failure here must not block the page, the fallbacks are enough to filter.
  useEffect(() => {
    let cancelled = false;
    api.get('/admin/audit/filters')
      .then(({ data }) => { if (!cancelled && data) setOptions((o) => ({ actions: data.actions?.length ? data.actions : o.actions, targetTypes: data.targetTypes?.length ? data.targetTypes : o.targetTypes, admins: data.admins || [] })); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // The list. The request number makes sure a slow, older answer can never replace a newer one.
  useEffect(() => {
    const id = ++requestId.current;
    setState((s) => ({ ...s, status: s.rows.length ? 'refreshing' : 'loading', error: '' }));
    const q = apiQuery(applied);
    q.set('page', String(page));
    q.set('limit', String(limit));
    api.get(`/admin/audit?${q.toString()}`)
      .then((body) => { if (id === requestId.current) setState({ status: 'ready', rows: body.data || [], meta: body.meta || null, error: '' }); })
      .catch((err) => { if (id === requestId.current) setState((s) => ({ ...s, status: 'error', error: err.message || 'Could not load the audit log.' })); });
  }, [applied, page, limit, reloadKey]);

  const update = useCallback((changes) => {
    const next = new URLSearchParams(sp);
    Object.entries(changes).forEach(([k, v]) => { if (v) next.set(k, String(v)); else next.delete(k); });
    setSp(next, { replace: true });
  }, [sp, setSp]);

  function apply(e) {
    e.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) { setFormError('The "From" date must be on or before the "To" date.'); return; }
    setFormError('');
    update({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, draft[k].trim()])), page: '' }); // back to page 1
  }
  function reset() { setFormError(''); setSp(limit === 25 ? {} : { limit: String(limit) }, { replace: true }); }
  function removeFilter(key) { update({ [key]: '', page: '' }); }

  async function runExport() {
    setExporting(true);
    try {
      const { from, to } = dayRange(applied.from, applied.to);
      const body = Object.fromEntries(Object.entries({ ...applied, from, to }).filter(([, v]) => v));
      const { data } = await api.post('/admin/audit/export', body);
      saveTextFile(data.filename, data.csv);
      toast.success(data.truncated
        ? `Exported the newest ${data.rowCount} entries. There are more: narrow the filters to get the rest.`
        : `Exported ${data.rowCount} ${data.rowCount === 1 ? 'entry' : 'entries'}.`);
      setReloadKey((k) => k + 1); // the export is itself a new entry in the log
    } catch (err) {
      toast.error(err.message || 'The export failed.');
    } finally {
      setExporting(false);
    }
  }

  // ----- drop-down contents -----
  const actionGroups = useMemo(() => [...new Set(options.actions.map(groupOf))].sort(), [options.actions]);
  const withCurrent = (list, value) => (value && !list.includes(value) ? [...list, value] : list);
  const targetTypes = withCurrent(options.targetTypes, draft.targetType);

  // ----- filter chips -----
  const chips = FILTER_KEYS.filter((k) => applied[k]).map((k) => {
    const v = applied[k];
    const text = {
      adminId: `Admin: ${options.admins.find((a) => a.id === v)?.name || v}`,
      action: v.endsWith('.*') ? `Group: ${GROUP_LABELS[groupOf(v)] || v}` : `Action: ${actionLabel(v)}`,
      targetType: `Target: ${targetLabel(v)}`,
      targetId: `Target ID: ${v}`,
      result: `Result: ${v === 'success' ? 'Success' : 'Failed'}`,
      from: `From: ${v}`,
      to: `To: ${v}`,
    }[k];
    return { key: k, text };
  });

  const total = state.meta?.total ?? 0;
  const firstShown = total === 0 ? 0 : (page - 1) * limit + 1;
  const lastShown = Math.min(page * limit, total);
  const lastPage = Math.max(1, Math.ceil(total / limit));
  const busy = state.status === 'loading' || state.status === 'refreshing';

  return (
    <div className="aud">
      <header className="aud__head">
        <div>
          <h1>Audit log</h1>
          <p className="aud__sub">
            A record of what admins did. Entries cannot be edited or deleted.
            {!canSeeAll && ' You can see only your own actions.'}
          </p>
        </div>
        <div className="aud__tools">
          <button type="button" className="btn" onClick={() => setReloadKey((k) => k + 1)} disabled={busy}>Refresh</button>
          {canExport && (
            <button type="button" className="btn btn--primary" onClick={() => setConfirmExport(true)} disabled={exporting || total === 0}>
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          )}
        </div>
      </header>

      {/* ---------- Filters ---------- */}
      <form className="card aud-filters" onSubmit={apply} role="search" aria-label="Filter the audit log" noValidate>
        {canSeeAll && (
          <label>Admin
            <select value={draft.adminId} onChange={(e) => setDraft({ ...draft, adminId: e.target.value })}>
              <option value="">All admins</option>
              {withCurrent(options.admins.map((a) => a.id), draft.adminId).map((id) => {
                const a = options.admins.find((x) => x.id === id);
                return <option key={id} value={id}>{a ? `${a.name} (${ROLE_LABELS[a.role] || a.role})` : id}</option>;
              })}
            </select>
          </label>
        )}
        <label>Action
          <select value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value })}>
            <option value="">All actions</option>
            <optgroup label="Action groups">
              {actionGroups.map((g) => <option key={g} value={`${g}.*`}>{GROUP_LABELS[g] || g} (all)</option>)}
            </optgroup>
            <optgroup label="Single actions">
              {withCurrent(options.actions, draft.action.endsWith('.*') ? '' : draft.action).map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}
            </optgroup>
          </select>
        </label>
        <label>Target type
          <select value={draft.targetType} onChange={(e) => setDraft({ ...draft, targetType: e.target.value })}>
            <option value="">All targets</option>
            {targetTypes.map((t) => <option key={t} value={t}>{targetLabel(t)}</option>)}
          </select>
        </label>
        <label>Target ID
          <input type="text" value={draft.targetId} maxLength={100} placeholder="e.g. USR-1042" onChange={(e) => setDraft({ ...draft, targetId: e.target.value })} />
        </label>
        <label>Result
          <select value={draft.result} onChange={(e) => setDraft({ ...draft, result: e.target.value })}>
            <option value="">Any result</option>
            <option value="success">Success</option>
            <option value="failure">Failed</option>
          </select>
        </label>
        <label>From
          <input type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        </label>
        <label>To
          <input type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        </label>
        <div className="aud-filters__buttons">
          <button type="submit" className="btn btn--primary">Apply</button>
          <button type="button" className="btn" onClick={reset} disabled={chips.length === 0 && !FILTER_KEYS.some((k) => draft[k])}>Reset</button>
        </div>
        {formError && <p className="aud-error" role="alert">{formError}</p>}
      </form>

      {chips.length > 0 && (
        <div className="fb-chips" aria-label="Active filters">
          {chips.map((c) => (
            <span className="fb-chip" key={c.key}>
              {c.text}
              <button type="button" onClick={() => removeFilter(c.key)} aria-label={`Remove filter ${c.text}`}>×</button>
            </span>
          ))}
        </div>
      )}

      {/* ---------- Results ---------- */}
      {state.status === 'loading' && <LoadingSkeleton lines={8} />}
      {state.status === 'error' && <ErrorState message={state.error} onRetry={() => setReloadKey((k) => k + 1)} />}

      {(state.status === 'ready' || state.status === 'refreshing') && (
        <div className="dt" aria-busy={state.status === 'refreshing'}>
          <div className="dt__scroll">
            <table>
              <caption className="sr-only">Audit log entries, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Admin</th>
                  <th scope="col">Action</th>
                  <th scope="col">Target</th>
                  <th scope="col">Result</th>
                  <th scope="col">IP address</th>
                  <th scope="col">Summary</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="dt__state">
                      {page > 1 ? (
                        <>There are no entries on this page. <button type="button" className="aud-link" onClick={() => update({ page: '' })}>Go to the first page</button></>
                      ) : chips.length ? (
                        <>No entries match these filters. <button type="button" className="aud-link" onClick={reset}>Reset the filters</button></>
                      ) : (
                        'Nothing has been recorded yet.'
                      )}
                    </td>
                  </tr>
                ) : state.rows.map((e) => (
                  <tr key={e.id} data-clickable="true" onClick={() => setSelected(e)}>
                    <td className="aud-nowrap">
                      <button type="button" className="aud-link" onClick={(ev) => { ev.stopPropagation(); setSelected(e); }}>
                        {formatDateTime(e.time)}<span className="sr-only">, open details</span>
                      </button>
                    </td>
                    <td>
                      <div>{e.adminName || e.adminId}</div>
                      {e.role && <div className="aud-muted">{ROLE_LABELS[e.role] || e.role}</div>}
                    </td>
                    <td><code className="aud-action">{e.action}</code></td>
                    <td>
                      {e.targetId
                        ? <><div className="aud-muted">{targetLabel(e.targetType)}</div><code>{e.targetId}</code></>
                        : <span className="aud-muted">–</span>}
                    </td>
                    <td><ResultChip result={e.result} /></td>
                    <td>{e.ip ? <code>{e.ip}</code> : <span className="aud-muted">–</span>}</td>
                    <td>{describeEntry(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="dt__foot">
            <span aria-live="polite">
              {total === 0 ? 'No entries' : `Showing ${firstShown}–${lastShown} of ${total}`}
              {state.meta?.updatedAt && <span className="dt__fresh"> · Updated {formatDateTime(state.meta.updatedAt)}</span>}
            </span>
            <span className="aud-pager">
              <label className="aud-size">Rows
                <select value={limit} onChange={(e) => update({ limit: e.target.value === '25' ? '' : e.target.value, page: '' })}>
                  {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <button type="button" className="btn" disabled={page <= 1 || busy} onClick={() => update({ page: page - 1 > 1 ? page - 1 : '' })}>Previous</button>
              <span>Page {page} of {lastPage}</span>
              <button type="button" className="btn" disabled={page >= lastPage || busy} onClick={() => update({ page: page + 1 })}>Next</button>
            </span>
          </div>
        </div>
      )}

      {selected && <EntryDrawer entry={selected} onClose={() => setSelected(null)} />}

      <ConfirmDialog
        open={confirmExport}
        title="Export the audit log?"
        message={`This downloads up to 10,000 entries that match the filters now shown${chips.length ? '' : ' (none, so the newest entries)'} as a CSV file. The export is recorded in the audit log with your name.`}
        confirmLabel="Export CSV"
        onConfirm={() => { setConfirmExport(false); runExport(); }}
        onCancel={() => setConfirmExport(false)}
      />
    </div>
  );
}
