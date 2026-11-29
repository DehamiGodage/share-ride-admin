import { useEffect, useId, useRef, useState } from 'react';
import { activeKeys, chipValue, isEmpty } from './filterUtils.js';
import './kit.css';

/*
  <FilterBar
    search={search} onSearchChange={setSearch} searchPlaceholder="Search name, email, mobile or user ID"
    fields={FIELDS} values={filters} onChange={setFilters}
    extra={<button className="btn">Export CSV</button>}
  />

  The search box waits 300 ms after the last keystroke. Filters are applied with the "Apply filters" button,
  so the page loads once, not on every change. "values" only contains the filters that are set.
*/
export default function FilterBar({
  fields = [], values = {}, onChange,
  search, onSearchChange, searchLabel = 'Search', searchPlaceholder = 'Search',
  extra,
}) {
  const panelId = useId();
  const toggleRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({});
  const [text, setText] = useState(search ?? '');
  const [prevSearch, setPrevSearch] = useState(search ?? '');

  // Keep the box in step when the page changes the search itself (for example "Clear all")
  if ((search ?? '') !== prevSearch) {
    setPrevSearch(search ?? '');
    setText(search ?? '');
  }

  // Wait 300 ms after the last keystroke before telling the page
  useEffect(() => {
    if (!onSearchChange || text === (search ?? '')) return undefined;
    const timer = setTimeout(() => onSearchChange(text), 300);
    return () => clearTimeout(timer);
  }, [text, search, onSearchChange]);

  const active = activeKeys(fields, values);
  const searchActive = Boolean(search);
  const chipCount = active.length + (searchActive ? 1 : 0);

  const openPanel = () => { setDraft({ ...values }); setOpen(true); };
  const closePanel = () => { setOpen(false); toggleRef.current?.focus(); };
  const setPart = (key, part, val) => setDraft((d) => ({ ...d, [key]: { ...d[key], [part]: val } }));

  const draftError = fields.map((f) => {
    const v = draft[f.key];
    if (f.type === 'daterange' && v?.from && v?.to && v.from > v.to) {
      return `${f.label}: the From date must not be after the To date.`;
    }
    if (f.type === 'range' && (v?.min ?? '') !== '' && (v?.max ?? '') !== '' && Number(v.min) > Number(v.max)) {
      return `${f.label}: the minimum must not be above the maximum.`;
    }
    return null;
  }).find(Boolean);

  const apply = (e) => {
    e.preventDefault();
    if (draftError) return;
    const next = {};
    fields.forEach((f) => { if (!isEmpty(f, draft[f.key])) next[f.key] = draft[f.key]; });
    onChange?.(next);
    closePanel();
  };

  const remove = (key) => {
    const next = { ...values };
    delete next[key];
    onChange?.(next);
  };

  const clearAll = () => {
    onChange?.({});
    if (searchActive) onSearchChange?.('');
  };

  const control = (f) => {
    const id = `${panelId}-${f.key}`;
    const v = draft[f.key];

    if (f.type === 'select' || f.type === 'boolean') {
      const options = f.type === 'boolean' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : f.options || [];
      return (
        <div className="fbar__field" key={f.key}>
          <label htmlFor={id}>{f.label}</label>
          <select id={id} value={v ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}>
            <option value="">Any</option>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      );
    }

    if (f.type === 'daterange' || f.type === 'range') {
      const date = f.type === 'daterange';
      const [a, b] = date ? ['from', 'to'] : ['min', 'max'];
      return (
        <fieldset className="fbar__field" key={f.key}>
          <legend>{f.label}</legend>
          <div className="fbar__pair">
            <input type={date ? 'date' : 'number'} aria-label={`${f.label} ${date ? 'from' : 'minimum'}`}
              min={date ? undefined : f.min} max={date ? undefined : f.max}
              value={v?.[a] ?? ''} onChange={(e) => setPart(f.key, a, e.target.value)} />
            <span aria-hidden="true">–</span>
            <input type={date ? 'date' : 'number'} aria-label={`${f.label} ${date ? 'to' : 'maximum'}`}
              min={date ? undefined : f.min} max={date ? undefined : f.max}
              value={v?.[b] ?? ''} onChange={(e) => setPart(f.key, b, e.target.value)} />
          </div>
        </fieldset>
      );
    }

    return (
      <div className="fbar__field" key={f.key}>
        <label htmlFor={id}>{f.label}</label>
        <input id={id} type={f.type === 'date' ? 'date' : 'text'} value={v ?? ''}
          onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} />
      </div>
    );
  };

  return (
    <div className="fbar">
      <div className="fbar__row">
        {onSearchChange && (
          <div className="fbar__search" role="search">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8"
              strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <input type="search" aria-label={searchLabel} placeholder={searchPlaceholder}
              value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        )}

        {fields.length > 0 && (
          <button ref={toggleRef} type="button" className="btn fbar__toggle" aria-expanded={open} aria-controls={panelId}
            onClick={() => (open ? closePanel() : openPanel())}>
            Filters{active.length > 0 && <span className="tab__count">{active.length}</span>}
          </button>
        )}

        {extra && <div className="fbar__extra">{extra}</div>}
      </div>

      {open && (
        <form id={panelId} className="fbar__panel" onSubmit={apply}
          onKeyDown={(e) => { if (e.key === 'Escape') closePanel(); }}>
          <div className="fbar__grid">{fields.map(control)}</div>
          {draftError && <p className="fbar__error" role="alert">{draftError}</p>}
          <div className="fbar__actions">
            <button type="button" className="btn" onClick={closePanel}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={Boolean(draftError)}>Apply filters</button>
          </div>
        </form>
      )}

      {chipCount > 0 && (
        <ul className="fbar__chips" aria-label="Active filters">
          {searchActive && (
            <li className="fchip">
              <span>Search: {search}</span>
              <button type="button" aria-label="Remove search" onClick={() => onSearchChange?.('')}>✕</button>
            </li>
          )}
          {fields.filter((f) => active.includes(f.key)).map((f) => (
            <li className="fchip" key={f.key}>
              <span>{f.label}: {chipValue(f, values[f.key])}</span>
              <button type="button" aria-label={`Remove filter ${f.label}`} onClick={() => remove(f.key)}>✕</button>
            </li>
          ))}
          <li><button type="button" className="fbar__clear" onClick={clearAll}>Clear all</button></li>
        </ul>
      )}

      <p className="sr-only" aria-live="polite">{chipCount} {chipCount === 1 ? 'filter' : 'filters'} active</p>
    </div>
  );
}