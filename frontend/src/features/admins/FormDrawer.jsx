/*
  A side panel with a form in it (invite an admin, change a role). Same behaviour as the audit detail panel:
  focus moves in when it opens and back to the button that opened it, Escape closes it, Tab stays inside.
*/
import { useEffect, useId, useRef } from 'react';

export default function FormDrawer({ title, onClose, children }) {
  const panel = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement;
    panel.current?.querySelector('input, select, textarea, button')?.focus();
    return () => { if (opener && typeof opener.focus === 'function') opener.focus(); };
  }, []);

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = [...(panel.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])') || [])];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  return (
    <>
      <div className="kit-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={panel} className="kit-drawer adm-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}>
        <header className="kit-drawer__head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </header>
        <div className="kit-drawer__body">{children}</div>
      </aside>
    </>
  );
}