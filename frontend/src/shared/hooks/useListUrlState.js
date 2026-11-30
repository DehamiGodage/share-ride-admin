import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fromQuery, queryKeys, toQuery } from '../components/filterUtils.js';

// Email, phone numbers and old-style NICs stay out of the address bar
const looksPersonal = (q) => /@/.test(q) || /^[+\d][\d\s-]{3,}$/.test(q) || /^\d{9}[vVxX]$/.test(q);

/*
  Keeps a list page's tab, search and filters in the address bar.

    const FIELDS = [...];   // define it OUTSIDE the component, so it stays the same object
    const { tab, search, filters, setTab, setSearch, setFilters } = useListUrlState(FIELDS, { defaultTab: 'all' });

    const list = useListQuery('/admin/users', {
      params: { tab, ...toQuery(FIELDS, filters) },
      search,
    });

  History: changing the tab or the filters adds a history entry, so Back undoes it.
  Typing in the search box replaces the current entry, so Back does not step through every search.
  Any change also drops "page", so a different view starts on page 1.
  Needs React Router 6.4 or newer.
*/
export default function useListUrlState(fields, { defaultTab = null } = {}) {
  const [params, setParams] = useSearchParams();
  const [privateSearch, setPrivateSearch] = useState(''); // searches that must not appear in the URL

  const tab = params.get('tab') || defaultTab;
  const search = privateSearch || params.get('q') || '';
  const filters = useMemo(() => fromQuery(fields, params), [fields, params]);

  const update = useCallback((mutate, replace = false) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      mutate(next);
      next.delete('page');
      return next;
    }, { replace });
  }, [setParams]);

  const setTab = useCallback((t) => update((n) => {
    if (!t || t === defaultTab) n.delete('tab');
    else n.set('tab', t);
  }), [update, defaultTab]);

  const setSearch = useCallback((q) => {
    const personal = looksPersonal(q);
    setPrivateSearch(personal ? q : '');
    update((n) => {
      if (q && !personal) n.set('q', q);
      else n.delete('q');
    }, true);
  }, [update]);

  const setFilters = useCallback((values) => update((n) => {
    fields.forEach((f) => queryKeys(f).forEach((k) => n.delete(k)));
    Object.entries(toQuery(fields, values)).forEach(([k, v]) => n.set(k, v));
  }), [update, fields]);

  return { tab, search, filters, setTab, setSearch, setFilters };
}