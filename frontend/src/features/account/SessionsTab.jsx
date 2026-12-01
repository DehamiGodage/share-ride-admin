import { useEffect, useState } from 'react';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, useToast } from '../../shared/components';
import { formatDateTime } from '../../shared/utils/format.js';
import { describeDevice } from './describeDevice.js';

export default function SessionsTab() {
  const { signOut } = useAuth();
  const toast = useToast();
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [target, setTarget] = useState(null); // the session waiting for confirmation

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/admin/account/sessions');
        if (!cancelled) setState({ status: 'ready', rows: data || [], error: '' });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', rows: [], error: err.message });
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  const reload = () => { setState((s) => ({ ...s, status: 'loading' })); setReloadKey((k) => k + 1); };

  async function confirmSignOut() {
    const session = target;
    setTarget(null);
    if (!session) return;
    if (session.current) {
      await signOut(); // this device: the normal sign out (also clears it here)
      return;
    }
    try {
      await api.delete(`/admin/account/sessions/${session.id}`);
      toast.success('Device signed out.');
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <section className="card acc-card" aria-labelledby="acc-sessions">
      <h2 id="acc-sessions">Active sessions</h2>
      <p className="acc-card__hint">
         Browsers where you are signed in. Sign out any you do not recognise. A device you sign out is signed out immediately.
     </p>

      {state.status === 'loading' && <LoadingSkeleton lines={3} />}
      {state.status === 'error' && <ErrorState message={state.error} onRetry={reload} />}
      {state.status === 'ready' && state.rows.length === 0 && <EmptyState title="No active sessions" />}

      {state.status === 'ready' && state.rows.length > 0 && (
        <div className="acc-table__scroll">
          <table className="acc-table">
            <thead>
              <tr><th>Device</th><th>IP address</th><th>Signed in</th><th>Last seen</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {state.rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    {describeDevice(s.device)}{' '}
                    {s.current && <span className="chip chip--green"><span aria-hidden="true">✓</span>This device</span>}
                  </td>
                  <td>{s.ip || '–'}</td>
                  <td>{formatDateTime(s.signedInAt)}</td>
                  <td>{formatDateTime(s.lastSeenAt)}</td>
                  <td><button type="button" className="btn" onClick={() => setTarget(s)}>Sign out</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(target)}
        title={target?.current ? 'Sign out of this device?' : 'Sign out this device?'}
        message={target ? `${describeDevice(target.device)}${target.ip ? ` (${target.ip})` : ''} will be signed out.` : ''}
        confirmLabel="Sign out"
        danger
        onConfirm={confirmSignOut}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
}