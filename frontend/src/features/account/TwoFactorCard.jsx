import { useEffect, useState } from 'react';
import { api } from '../../shared/api/client.js';
import { useToast } from '../../shared/components';
import PasswordInput from './PasswordInput.jsx';

/*
  Flow:  null -> 'password' (confirm it is you) -> 'scan' (QR + first code) -> 'codes' (backup codes, shown once)
  "purpose" is 'setup' (new authenticator) or 'codes' (only new backup codes, no QR step).
*/
export default function TwoFactorCard({ account, onReload }) {
  const toast = useToast();
  const [flow, setFlow] = useState(null);
  const [purpose, setPurpose] = useState('setup');
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState(null); // { secret, qrDataUrl }
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reset = () => {
    setFlow(null); setPassword(''); setSetup(null); setCode(''); setCodes([]);
    setSaved(false); setBusy(false); setError('');
  };
  const start = (p) => { reset(); setPurpose(p); setFlow('password'); };

  // The codes are already active on the server and are never shown again, so warn before leaving
  useEffect(() => {
    if (flow !== 'codes' || saved) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [flow, saved]);

  async function submitPassword(e) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      if (purpose === 'setup') {
        const { data } = await api.post('/admin/account/2fa/setup', { currentPassword: password });
        setSetup(data);
        setFlow('scan');
      } else {
        const { data } = await api.post('/admin/account/2fa/backup-codes', { currentPassword: password });
        setCodes(data.backupCodes);
        setFlow('codes');
      }
      setPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e) {
    e.preventDefault();
    if (code.replace(/\s/g, '').length !== 6 || busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/admin/account/2fa/confirm', { code: code.replace(/\s/g, '') });
      setCodes(data.backupCodes);
      setSetup(null);
      setCode('');
      setFlow('codes');
    } catch (err) {
      setError(err.message); // the old authenticator keeps working until this succeeds
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      toast.info('Backup codes copied.');
    } catch {
      toast.error('Could not copy. Select the codes and copy them by hand.');
    }
  }

  function downloadCodes() {
    const blob = new Blob([`Share-Ride Admin backup codes\nEach code works once.\n\n${codes.join('\n')}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'share-ride-backup-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  function finish() {
    toast.success('2-step verification is up to date.');
    reset();
    onReload();
  }

  const left = account.backupCodesRemaining;

  return (
    <section className="card acc-card" aria-labelledby="acc-2fa">
      <h2 id="acc-2fa">2-step verification</h2>
      <p className="acc-card__hint">Required for every admin. You enter a 6-digit code from your authenticator app when you sign in.</p>

      <div className="acc-status">
        <span className={`chip ${account.twoFactorEnabled ? 'chip--green' : 'chip--red'}`}>
          <span aria-hidden="true">{account.twoFactorEnabled ? '✓' : '✕'}</span>
          {account.twoFactorEnabled ? 'On' : 'Off'}
        </span>
        {account.twoFactorEnabled && (
          <span>{left} backup {left === 1 ? 'code' : 'codes'} left{left <= 2 ? '. Generate new codes soon.' : '.'}</span>
        )}
      </div>

      {flow === null && (
        <div className="acc-actions">
          <button type="button" className="btn btn--primary" onClick={() => start('setup')}>
            {account.twoFactorEnabled ? 'Change authenticator' : 'Set up 2-step verification'}
          </button>
          {account.twoFactorEnabled && (
            <button type="button" className="btn" onClick={() => start('codes')}>Generate new backup codes</button>
          )}
        </div>
      )}

      {flow === 'password' && (
        <form className="acc-panel acc-form" onSubmit={submitPassword}>
          <strong>Confirm it is you</strong>
          <PasswordInput id="acc-2fa-password" label="Current password" value={password} onChange={setPassword}
            autoComplete="current-password" autoFocus />
          {purpose === 'codes' && <p className="acc-note">Your old backup codes stop working as soon as you continue.</p>}
          {error && <p className="acc-error" role="alert">{error}</p>}
          <div className="acc-actions">
            <button type="submit" className="btn btn--primary" disabled={!password || busy}>{busy ? 'Checking…' : 'Continue'}</button>
            <button type="button" className="btn" onClick={reset}>Cancel</button>
          </div>
        </form>
      )}

      {flow === 'scan' && setup && (
        <form className="acc-panel" onSubmit={submitCode}>
          <strong>Scan the code with your authenticator app</strong>
          <div className="acc-qr">
            <img src={setup.qrDataUrl} alt="QR code for your authenticator app" />
            <div>
              <p className="acc-note">Cannot scan? Choose “Enter a setup key” in the app and type:</p>
              <p className="acc-secret">{(setup.secret.match(/.{1,4}/g) || []).join(' ')}</p>
            </div>
          </div>
          <div className="acc-field">
            <label htmlFor="acc-2fa-code">Enter the 6-digit code from the app</label>
            <input id="acc-2fa-code" className="acc-input" inputMode="numeric" autoComplete="one-time-code" maxLength={7}
              value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ''))} autoFocus />
          </div>
          <p className="acc-note">Your current authenticator keeps working until this code is accepted.</p>
          {error && <p className="acc-error" role="alert">{error}</p>}
          <div className="acc-actions">
            <button type="submit" className="btn btn--primary" disabled={code.replace(/\s/g, '').length !== 6 || busy}>
              {busy ? 'Checking…' : 'Verify and turn on'}
            </button>
            <button type="button" className="btn" onClick={reset}>Cancel</button>
          </div>
        </form>
      )}

      {flow === 'codes' && (
        <div className="acc-panel">
          <strong>Your backup codes</strong>
          <p className="acc-note">Each code works once. Keep them somewhere safe. They are shown only now, and you will not be able to see them again.</p>
          <ul className="acc-codes" aria-label="Backup codes">
            {codes.map((c) => <li key={c}>{c}</li>)}
          </ul>
          <div className="acc-actions">
            <button type="button" className="btn" onClick={copyCodes}>Copy</button>
            <button type="button" className="btn" onClick={downloadCodes}>Download .txt</button>
          </div>
          <label className="acc-check" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            <span>I have saved these codes</span>
          </label>
          <div className="acc-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn--primary" disabled={!saved} onClick={finish}>Done</button>
          </div>
        </div>
      )}
    </section>
  );
}