/*
  403 NO PERMISSION (P26): names the role that is needed and has a "Request access" button.
  "Request access" does NOT grant anything. It sends one note (POST /admin/access-requests) that a Super Admin can
  read in the Audit log, and the Super Admin changes the role in Admin accounts if they agree.
  The needed role is read from the page list (APP_ROUTES) for the address the admin is on.
*/
import { useState } from 'react';
import { Link, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { APP_ROUTES, ROLE_LABEL } from '../../app/routes.js';
import './systemPages.css';

export default function AccessDenied({ area, level = 'view' }) {
  const { pathname } = useLocation();
  const { role } = useAuth();
  const [note, setNote] = useState('');
  const [state, setState] = useState({ status: 'idle', error: '' }); // idle | sending | sent | error

  const route = APP_ROUTES.find((r) => matchPath({ path: r.path, end: true }, pathname));
  const needed = (route?.roles || []).map((r) => ROLE_LABEL[r] || r);
  const mine = ROLE_LABEL[role] || role || 'your role';

  async function request(e) {
    e.preventDefault();
    setState({ status: 'sending', error: '' });
    try {
      await api.post('/admin/access-requests', { path: pathname, area, level, note: note.trim() || undefined });
      setState({ status: 'sent', error: '' });
    } catch (err) {
      setState({ status: 'error', error: err.message || 'The request could not be sent.' });
    }
  }

  return (
    <section className="sp-card" aria-labelledby="sp-403">
      <p className="sp-code" aria-hidden="true">403</p>
      <h1 id="sp-403">You do not have access to this page</h1>
      <p>
        {route ? <><strong>{route.title}</strong> is open to: </> : 'This page is open to: '}
        <strong>{needed.length ? needed.join(', ') : 'a role with more access'}</strong>.
        You are signed in as <strong>{mine}</strong>.
      </p>

      {state.status === 'sent' ? (
        <p className="sp-ok" role="status">Your request was sent. A Super Admin can see it in the Audit log and can change your role if they agree.</p>
      ) : (
        <form className="sp-form" onSubmit={request}>
          <label htmlFor="sp-note">Why do you need it? (optional)</label>
          <textarea id="sp-note" rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          {state.status === 'error' && <p className="sp-error" role="alert">{state.error}</p>}
          <button type="submit" className="btn btn--primary" disabled={state.status === 'sending'}>
            {state.status === 'sending' ? 'Sending…' : 'Request access'}
          </button>
        </form>
      )}

      <div className="sp-actions"><Link className="btn" to="/">Go to the Dashboard</Link></div>
    </section>
  );
}