import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../shared/api/client.js';
import { ErrorState, LoadingSkeleton, Tabs } from '../../shared/components';
import ProfileTab from './ProfileTab.jsx';
import SecurityTab from './SecurityTab.jsx';
import SessionsTab from './SessionsTab.jsx';
import './account.css';

const TABS = [
  { key: 'profile', label: 'Profile & preferences' },
  { key: 'security', label: 'Password & 2-step' },
  { key: 'sessions', label: 'Active sessions' },
];

export default function AccountPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = TABS.some((t) => t.key === requested) ? requested : 'profile';

  const [state, setState] = useState({ status: 'loading', account: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get('/admin/account');
        if (!cancelled) setState({ status: 'ready', account: data, error: '' });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', account: null, error: err.message });
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);
  const setAccount = (account) => setState((s) => ({ ...s, account }));
  const setTab = (key) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (key === 'profile') next.delete('tab');
    else next.set('tab', key);
    return next;
  }, { replace: true });

  return (
    <section className="acc">
      <header className="acc__head">
        <h1>My account &amp; security</h1>
        <p className="acc__sub">Your profile, password, 2-step verification and signed-in devices.</p>
      </header>

      {state.status === 'loading' && <LoadingSkeleton lines={6} />}
      {state.status === 'error' && <ErrorState message={state.error} onRetry={reload} />}

      {state.status === 'ready' && (
        <>
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          {tab === 'profile' && <ProfileTab account={state.account} onChange={setAccount} />}
          {tab === 'security' && <SecurityTab account={state.account} onReload={reload} />}
          {tab === 'sessions' && <SessionsTab />}
        </>
      )}
    </section>
  );
}