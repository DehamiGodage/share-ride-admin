/*
  The detail panel for ONE audit entry (opens from the table).
  Shows who, when, what, the reason that was typed, and a before / after comparison for changes.
  It never edits anything: the audit log is read-only.
*/
import { useEffect, useRef } from 'react';
import { formatDateTime } from '../../shared/utils/format.js';
import { ROLE_LABELS, actionLabel, diffRows, targetLabel } from './auditLabels.js';

function Row({ label, children }) {
  return (
    <div className="aud-detail__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Changes({ before, after }) {
  const rows = diffRows(before, after);
  if (rows === null) {
    return (
      <div className="aud-raw">
        <div><h4>Before</h4><pre>{JSON.stringify(before, null, 2)}</pre></div>
        <div><h4>After</h4><pre>{JSON.stringify(after, null, 2)}</pre></div>
      </div>
    );
  }
  if (rows.length === 0) return <p className="aud-muted">This action did not record a before and after.</p>;
  return (
    <div className="aud-scroll">
      <table className="aud-diff">
        <caption className="sr-only">Before and after values</caption>
        <thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.changed ? 'aud-diff__changed' : undefined}>
              <th scope="row">{r.key}{r.changed && <span className="sr-only"> (changed)</span>}</th>
              <td>{r.before ?? <span className="aud-muted">not set</span>}</td>
              <td>{r.after ?? <span className="aud-muted">not set</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function EntryDrawer({ entry, onClose }) {
  const closeRef = useRef(null);
  const panelRef = useRef(null);

  // Focus moves into the panel when it opens and goes back to the row that opened it when it closes.
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    return () => { if (opener && typeof opener.focus === 'function') opener.focus(); };
  }, []);

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    // Keep Tab inside the panel while it is open
    const items = panelRef.current?.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!items || items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  const ok = entry.result === 'success';
  const hasChange = entry.before != null || entry.after != null;

  return (
    <>
      <div className="kit-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        className="kit-drawer aud-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="aud-drawer-title"
        onKeyDown={onKeyDown}
      >
        <header className="kit-drawer__head">
          <h2 id="aud-drawer-title">{actionLabel(entry.action)}</h2>
          <button type="button" className="btn" ref={closeRef} onClick={onClose}>Close</button>
        </header>

        <div className="kit-drawer__body">
          <p className="aud-code"><code>{entry.action}</code></p>
          <dl className="aud-detail">
            <Row label="Result">
              <span className={`chip ${ok ? 'chip--green' : 'chip--red'}`}>
                <span aria-hidden="true">{ok ? '✓' : '✕'}</span>{ok ? 'Success' : 'Failed'}
              </span>
            </Row>
            <Row label="When">
              {formatDateTime(entry.time)}
              <span className="aud-muted"> · {new Date(entry.time).toISOString()} (UTC)</span>
            </Row>
            <Row label="Admin">
              {entry.adminName || entry.adminId}
              {entry.role && <span className="aud-muted"> · {ROLE_LABELS[entry.role] || entry.role}</span>}
              {entry.adminName && <span className="aud-muted"> · <code>{entry.adminId}</code></span>}
            </Row>
            <Row label="Target">
              {entry.targetId
                ? <>{entry.targetType ? `${targetLabel(entry.targetType)} ` : ''}<code>{entry.targetId}</code></>
                : <span className="aud-muted">none</span>}
            </Row>
            <Row label="IP address">{entry.ip ? <code>{entry.ip}</code> : <span className="aud-muted">not recorded</span>}</Row>
            <Row label="Reason">{entry.reason ? <span className="aud-reason">{entry.reason}</span> : <span className="aud-muted">No reason was given.</span>}</Row>
          </dl>

          <h3 className="aud-drawer__h3">Changes</h3>
          {hasChange ? <Changes before={entry.before} after={entry.after} /> : <p className="aud-muted">This action did not record a before and after.</p>}
        </div>
      </aside>
    </>
  );
}
