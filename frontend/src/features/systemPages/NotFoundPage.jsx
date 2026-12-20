/*
  404 NOT FOUND (P26): says which address was not found, offers a box to find a page, and a link to the Dashboard.
  The box searches the pages THIS admin may open (the same list as the sidebar, filtered by permission), so it never
  suggests a page that would only answer 403.
*/
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import { APP_ROUTES, ROUTE_PERMISSIONS } from '../../app/routes.js';
import './systemPages.css';

export default function NotFoundPage() {
  const { pathname } = useLocation();
  const { can, role } = useAuth();
  const [query, setQuery] = useState('');

  // Pages in the sidebar (they have a group), without ":id" pages, that this admin may open.
  const pages = useMemo(() => APP_ROUTES.filter((r) => {
    if (!r.group || r.path.includes(':')) return false;
    if (r.roles && role && !r.roles.includes(role)) return false;
    const perm = ROUTE_PERMISSIONS[r.id];
    return perm === null || (perm && can(perm.area, perm.level || 'view'));
  }), [can, role]);

  const q = query.trim().toLowerCase();
  const matches = q ? pages.filter((p) => `${p.title} ${p.group}`.toLowerCase().includes(q)).slice(0, 8) : [];

  return (
    <section className="sp-card" aria-labelledby="sp-404">
      <p className="sp-code" aria-hidden="true">404</p>
      <h1 id="sp-404">Page not found</h1>
      <p>There is nothing at <code className="sp-path">{pathname}</code>. The link may be old, or the address may have a typo.</p>

      <form className="sp-find" role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="sp-find-input">Find a page</label>
        <input id="sp-find-input" type="search" value={query} autoComplete="off" placeholder="For example: audit, drivers, rides"
          onChange={(e) => setQuery(e.target.value)} />
      </form>
      <div aria-live="polite">
        {q && matches.length === 0 && <p className="sp-muted">No page matches "{query.trim()}".</p>}
        {matches.length > 0 && (
          <ul className="sp-results">
            {matches.map((p) => <li key={p.id}><Link to={p.path}>{p.title}</Link> <span className="sp-muted">{p.group}</span></li>)}
          </ul>
        )}
      </div>

      <div className="sp-actions"><Link className="btn btn--primary" to="/">Go to the Dashboard</Link></div>
    </section>
  );
}