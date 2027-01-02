
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  REASON_MIN, REASON_MAX,
  fetchSettings, fetchCanEdit, saveSetting, fetchHistory, revertSetting, fetchImpact,
  when, toLocalInput, same, formatValue, toInput, rangeText, parseField,
} from './settings.js';
import './settings.css';

// ---------------------------------------------------------------- the page
export default function SettingsPage() {
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [canEdit, setCanEdit] = useState(false);
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState(null);
  const [notice, setNotice] = useState('');
  const noticeTimer = useRef(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      setItems(await fetchSettings());
    } catch (err) {
      setLoadError(err?.message || 'Could not load the settings.');
    }
  }, []);

  useEffect(() => {
    load();
    fetchCanEdit().then(setCanEdit).catch(() => setCanEdit(false));
    return () => clearTimeout(noticeTimer.current);
  }, [load]);

  const showNotice = useCallback((text) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(''), 6000);
  }, []);

  const closeDrawer = useCallback(() => setOpenKey(null), []);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (items || []).filter(
      (s) => !q || [s.label, s.area, s.description, s.source].some((t) => String(t || '').toLowerCase().includes(q))
    );
    const map = new Map();
    matches.forEach((s) => {
      if (!map.has(s.area)) map.set(s.area, []);
      map.get(s.area).push(s);
    });
    return [...map.entries()];
  }, [items, query]);

  const open = items?.find((s) => s.key === openKey) || null;

  return (
    <div className="st-page">
      <header className="st-head">
        <div>
          <h1>Settings</h1>
          <p className="st-lede">
            Values the apps and services read.{' '}
            {canEdit
              ? 'Every change is saved with a reason and can be reverted.'
              : 'You can view settings and their history. Only a Super Admin can change them.'}
          </p>
        </div>
        <input
          className="st-search"
          type="search"
          placeholder="Search settings"
          aria-label="Search settings"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      <p className="st-notice" role="status" aria-live="polite">{notice}</p>

      {loadError && !items && (
        <div className="st-empty" role="alert">
          <p>{loadError}</p>
          <button className="st-btn" onClick={load}>Try again</button>
        </div>
      )}

      {!items && !loadError && <p className="st-empty">Loading settings</p>}

      {items && groups.length === 0 && (
        <p className="st-empty">{query ? `No settings match "${query}".` : 'No settings have been set up yet.'}</p>
      )}

      {groups.map(([area, rows]) => (
        <section key={area} className="st-area" aria-labelledby={`area-${area}`}>
          <h2 id={`area-${area}`}>{area}</h2>
          <div className="st-scroll">
            <table className="st-table">
              <thead>
                <tr>
                  <th scope="col">Setting</th>
                  <th scope="col">Current value</th>
                  <th scope="col">Default or source</th>
                  <th scope="col">Last changed</th>
                  <th scope="col"><span className="st-sr">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <Row key={s.key} setting={s} canEdit={canEdit} onOpen={() => setOpenKey(s.key)} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {open && (
        <Drawer
          setting={open}
          canEdit={canEdit}
          onClose={closeDrawer}
          onReload={load}
          onDone={(text) => { showNotice(text); closeDrawer(); load(); }}
        />
      )}
    </div>
  );
}

function ValueLines({ value }) {
  return Array.isArray(value)
    ? <ul className="st-lines">{value.map((l) => <li key={l}>{l}</li>)}</ul>
    : <span>{value}</span>;
}

function Row({ setting: s, canEdit, onOpen }) {
  const def = s.defaultValue ? formatValue(s, s.defaultValue) : null;
  return (
    <tr className={s.pending ? 'st-pending' : undefined}>
      <th scope="row">
        <span className="st-label">{s.label}</span>
        {s.description && <span className="st-desc">{s.description}</span>}
      </th>
      <td className="st-num">
        <ValueLines value={formatValue(s)} />
        {s.pending && (
          <span className="st-badge">Changes to {formatValue(s, s.pending.value)} on {when(s.pending.applyAt)}</span>
        )}
      </td>
      <td>
        {def && <ValueLines value={def} />}
        {s.source && <span className="st-desc">{s.source}</span>}
        {!def && !s.source && <span className="st-desc">Not set</span>}
      </td>
      <td>
        <span>{when(s.updatedAt)}</span>
        {s.updatedBy && <span className="st-desc">{s.updatedBy}</span>}
      </td>
      <td className="st-act">
        <button className="st-btn" onClick={onOpen} aria-label={`${canEdit ? 'Edit' : 'View'} ${s.label}`}>
          {canEdit ? 'Edit' : 'View'}
        </button>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------- drawer
function Drawer({ setting, canEdit, onClose, onReload, onDone }) {
  const [tab, setTab] = useState(canEdit ? 'value' : 'history');
  const ref = useRef(null);
  const returnTo = useRef(document.activeElement);

  useEffect(() => {
    ref.current?.focus();
    const back = returnTo.current;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, [onClose]);

  const trapTab = (e) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const nodes = [...ref.current.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')];
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="st-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="st-drawer" role="dialog" aria-modal="true" aria-labelledby="st-title" tabIndex={-1} ref={ref} onKeyDown={trapTab}>
        <div className="st-drawer-head">
          <div>
            <h2 id="st-title">{setting.label}</h2>
            <p className="st-desc">{setting.area}{setting.source ? `, ${setting.source}` : ''}</p>
          </div>
          <button className="st-btn st-quiet" onClick={onClose}>Close</button>
        </div>

        <div className="st-tabs" role="tablist">
          {canEdit && (
            <button role="tab" aria-selected={tab === 'value'} className={tab === 'value' ? 'on' : ''} onClick={() => setTab('value')}>Change value</button>
          )}
          <button role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>History</button>
        </div>

        <div className="st-drawer-body">
          {tab === 'value' && canEdit && (
            <EditForm key={setting.version} setting={setting} onStale={onReload} onDone={onDone} />
          )}
          {tab === 'history' && (
            <History setting={setting} canEdit={canEdit} onChanged={onReload} />
          )}
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- edit form
function EditForm({ setting, onStale, onDone }) {
  const fields = setting.fields || [];
  const initial = useMemo(
    () => Object.fromEntries(fields.map((f) => [f.key, toInput(setting.value?.[f.key])])),
    [setting] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [draft, setDraft] = useState(initial);
  const [reason, setReason] = useState('');
  const [applyAt, setApplyAt] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');
  const [impact, setImpact] = useState({ state: 'idle', text: '' });

  const parsed = useMemo(() => {
    const values = {};
    const errors = {};
    fields.forEach((f) => {
      const r = parseField(f, draft[f.key]);
      if (r.error) errors[f.key] = r.error; else values[f.key] = r.value;
    });
    return { values, errors };
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const valid = Object.keys(parsed.errors).length === 0;
  const changed = valid && fields.some((f) => !same(parsed.values[f.key], setting.value?.[f.key]));
  const trimmed = reason.trim();
  const reasonError = trimmed.length < REASON_MIN ? `Write a reason of at least ${REASON_MIN} characters.` : trimmed.length > REASON_MAX ? `Use at most ${REASON_MAX} characters.` : '';
  const applyDate = applyAt ? new Date(applyAt) : null;
  const applyError = applyDate && (Number.isNaN(applyDate.getTime()) || applyDate.getTime() <= Date.now()) ? 'Choose a time in the future.' : '';

  // Impact preview: only when the new value is valid and different. Quietly absent when there is no data.
  const valueKey = JSON.stringify(parsed.values);
  useEffect(() => {
    if (!changed) { setImpact({ state: 'idle', text: '' }); return undefined; }
    let cancelled = false;
    setImpact({ state: 'loading', text: '' });
    const timer = setTimeout(async () => {
      try {
        const text = await fetchImpact(setting.key, valueKey);
        if (!cancelled) setImpact(text ? { state: 'ready', text } : { state: 'none', text: '' });
      } catch {
        if (!cancelled) setImpact({ state: 'none', text: '' });
      }
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [changed, valueKey, setting.key]);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError('');
    if (!valid || !changed || reasonError || applyError) return;
    setSaving(true);
    try {
      await saveSetting(setting.key, {
        value: parsed.values,
        reason: trimmed,
        applyAt: applyDate ? applyDate.toISOString() : undefined,
        expectedVersion: setting.version,
      });
      onDone(applyDate ? `${setting.label} will change on ${when(applyDate)}.` : `${setting.label} updated.`);
    } catch (err) {
      if (err?.status === 409) {
        setServerError('Someone else changed this setting while you were editing. The latest value has been loaded. Check it and try again.');
        onStale();
      } else {
        setServerError(err?.message || 'Could not save the change.');
      }
      setSaving(false);
    }
  };

  const showErr = (f) => (submitted || draft[f.key] !== initial[f.key]) && parsed.errors[f.key];
  const newLines = valid && changed ? formatValue(setting, parsed.values) : null;

  return (
    <form onSubmit={submit} noValidate>
      {setting.description && <p className="st-explain">{setting.description}</p>}

      {setting.pending && (
        <p className="st-callout">A change to {formatValue(setting, setting.pending.value)} is already scheduled for {when(setting.pending.applyAt)}.</p>
      )}

      {fields.map((f) => {
        const id = `f-${f.key}`;
        const err = showErr(f);
        const unitLabel = f.type !== 'select' && f.unit ? ` (${f.unit})` : '';
        return (
          <div className="st-field" key={f.key}>
            <label htmlFor={id}>{fields.length > 1 ? f.label : 'New value'}{unitLabel}</label>
            {f.type === 'select' ? (
              <select id={id} value={draft[f.key]} aria-invalid={!!err} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}>
                <option value="" disabled>Choose</option>
                {f.options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
              </select>
            ) : (
              <input
                id={id}
                type="text"
                inputMode={f.type === 'text' ? 'text' : 'decimal'}
                value={draft[f.key]}
                aria-invalid={!!err}
                aria-describedby={`${id}-hint`}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              />
            )}
            <p id={`${id}-hint`} className={err ? 'st-error' : 'st-desc'}>
              {err || [rangeText(f), f.type === 'numberList' ? 'Separate numbers with commas.' : ''].filter(Boolean).join('. ')}
            </p>
          </div>
        );
      })}

      {newLines && (
        <div className="st-compare" aria-label="What will change">
          <div><span className="st-desc">Now</span><ValueLines value={formatValue(setting)} /></div>
          <div><span className="st-desc">After this change</span><ValueLines value={newLines} /></div>
        </div>
      )}

      {changed && impact.state !== 'none' && (
        <p className="st-impact" aria-live="polite">
          {impact.state === 'loading' ? 'Checking the effect on recent data' : impact.text}
        </p>
      )}

      <div className="st-field">
        <label htmlFor="st-reason">Reason for the change</label>
        <textarea
          id="st-reason"
          rows={3}
          value={reason}
          maxLength={REASON_MAX + 50}
          aria-invalid={submitted && !!reasonError}
          aria-describedby="st-reason-hint"
          onChange={(e) => setReason(e.target.value)}
        />
        <p id="st-reason-hint" className={submitted && reasonError ? 'st-error' : 'st-desc'}>
          {submitted && reasonError ? reasonError : 'Saved in the audit log with your name.'}
        </p>
      </div>

      <div className="st-field">
        <label htmlFor="st-apply">Apply at (optional)</label>
        <input
          id="st-apply"
          type="datetime-local"
          min={toLocalInput(new Date())}
          value={applyAt}
          aria-invalid={!!applyError}
          onChange={(e) => setApplyAt(e.target.value)}
        />
        <p className={applyError ? 'st-error' : 'st-desc'}>{applyError || 'Leave empty to apply the change now.'}</p>
      </div>

      {serverError && <p className="st-error st-block" role="alert">{serverError}</p>}

      <div className="st-actions">
        <button type="submit" className="st-btn st-primary" disabled={saving || (valid && !changed)}>
          {saving ? 'Saving' : applyDate ? 'Schedule change' : 'Save change'}
        </button>
        {valid && !changed && <span className="st-desc">The value is the same as the current one.</span>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- history
function History({ setting, canEdit, onChanged }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [revertVersion, setRevertVersion] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [revertError, setRevertError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setRows(await fetchHistory(setting.key));
    } catch (err) {
      setError(err?.message || 'Could not load the history.');
    }
  }, [setting.key]);

  useEffect(() => { load(); }, [load, setting.version]);

  const revert = async (row) => {
    const text = reason.trim();
    if (text.length < REASON_MIN) { setRevertError(`Write a reason of at least ${REASON_MIN} characters.`); return; }
    if (text.length > REASON_MAX) { setRevertError(`Use at most ${REASON_MAX} characters.`); return; }
    setBusy(true);
    setRevertError('');
    try {
      await revertSetting(setting.key, { version: row.version, reason: text });
      setRevertVersion(null);
      setReason('');
      await onChanged();
      await load();
    } catch (err) {
      setRevertError(err?.message || 'Could not revert the change.');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div role="alert"><p className="st-error">{error}</p><button className="st-btn" onClick={load}>Try again</button></div>;
  if (!rows) return <p className="st-desc">Loading history</p>;
  if (!rows.length) return <p className="st-desc">This setting has not been changed yet. It still has its default value.</p>;

  return (
    <div className="st-scroll">
      <table className="st-table st-history">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">Old value</th>
            <th scope="col">New value</th>
            <th scope="col">Reason</th>
            {canEdit && <th scope="col"><span className="st-sr">Revert</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <HistoryRow
              key={r.version}
              row={r}
              setting={setting}
              canEdit={canEdit}
              reverting={revertVersion === r.version}
              onStart={() => { setRevertVersion(r.version); setReason(''); setRevertError(''); }}
              onCancel={() => setRevertVersion(null)}
              reason={reason}
              setReason={setReason}
              busy={busy}
              error={revertError}
              onConfirm={() => revert(r)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryRow({ row: r, setting, canEdit, reverting, onStart, onCancel, reason, setReason, busy, error, onConfirm }) {
  const canRevert = canEdit && r.status === 'applied' && r.oldValue;
  return (
    <>
      <tr>
        <td>
          <span>{when(r.changedAt)}</span>
          {r.status !== 'applied' && <span className="st-badge">{r.status === 'scheduled' ? `Scheduled for ${when(r.applyAt)}` : 'Reverted'}</span>}
        </td>
        <td>{r.changedBy || 'Unknown'}</td>
        <td className="st-num"><ValueLines value={r.oldValue ? formatValue(setting, r.oldValue) : 'Default'} /></td>
        <td className="st-num"><ValueLines value={formatValue(setting, r.newValue)} /></td>
        <td>{r.reason}</td>
        {canEdit && (
          <td className="st-act">
            {canRevert && !reverting && <button className="st-btn" onClick={onStart} aria-label={`Revert the change from ${when(r.changedAt)}`}>Revert</button>}
          </td>
        )}
      </tr>
      {reverting && (
        <tr className="st-revert">
          <td colSpan={canEdit ? 6 : 5}>
            <p>Put the value back to <strong>{formatValue(setting, r.oldValue)}</strong>?</p>
            <label htmlFor="st-revert-reason" className="st-sr">Reason for reverting</label>
            <input
              id="st-revert-reason"
              type="text"
              placeholder="Reason for reverting"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={!!error}
              autoFocus
            />
            {error && <p className="st-error" role="alert">{error}</p>}
            <div className="st-actions">
              <button className="st-btn st-primary" onClick={onConfirm} disabled={busy}>{busy ? 'Reverting' : 'Revert change'}</button>
              <button className="st-btn st-quiet" onClick={onCancel} disabled={busy}>Cancel</button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
