import { useEffect, useState } from 'react';
import { api } from '../../shared/api/client.js';
import { ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, useToast } from '../../shared/components';
import { formatDate } from '../../shared/utils/format.js';
import { describeDevice } from './describeDevice.js';

// Browsers where "Trust this device" was ticked at sign-in. They skip the 2-step code until they expire.
export default function TrustedDevicesCard() {
  const toast = useToast();
  const [state, setState] = useState({ status: 'loading', rows: [], error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [target, setTarget] = useState(null); // a device, 'all', or null

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/admin/account/trusted-devices');
        if (!cancelled) setState({ status: 'ready', rows: data || [], error: '' });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', rows: [], error: err.message });
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  const reload = () => { setState((s) => ({ ...s, status: 'loading' })); setReloadKey((k) => k + 1); };

  async function confirmRemove() {
    const t = target;
    setTarget(null);
    if (!t) return;
    try {
      await api.delete(t === 'all' ? '/admin/account/trusted-devices' : `/admin/account/trusted-devices/${t.id}`);
      toast.success(t === 'all' ? 'All trusted devices removed.' : 'Device removed.');
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <section className="card acc-card" aria-labelledby="acc-trusted">
      <h2 id="acc-trusted">Trusted devices</h2>
      <p className="acc-card__hint">
        These browsers skip the 6-digit code when you sign in, for 30 days. Remove any you do not recognise.
        Changing your password or authenticator removes them all.
      </p>

      {state.status === 'loading' && <LoadingSkeleton lines={2} />}
      {state.status === 'error' && <ErrorState message={state.error} onRetry={reload} />}
      {state.status === 'ready' && state.rows.length === 0 && <EmptyState title="No trusted devices" />}

      {state.status === 'ready' && state.rows.length > 0 && (
        <>
          <div className="acc-table__scroll">
            <table className="acc-table">
              <thead>
                <tr><th>Device</th><th>Trusted until</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {state.rows.map((d) => (
                  <tr key={d.id}>
                    <td>{describeDevice(d.device)}</td>
                    <td>{formatDate(d.expiresAt)}</td>
                    <td><button type="button" className="btn" onClick={() => setTarget(d)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="acc-actions">
            <button type="button" className="btn" onClick={() => setTarget('all')}>Remove all</button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(target)}
        title={target === 'all' ? 'Remove all trusted devices?' : 'Remove this device?'}
        message={target === 'all'
          ? 'Every browser will ask for a 6-digit code the next time you sign in.'
          : target ? `${describeDevice(target.device)} will ask for a 6-digit code the next time you sign in.` : ''}
        confirmLabel="Remove"
        danger
        onConfirm={confirmRemove}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
}
