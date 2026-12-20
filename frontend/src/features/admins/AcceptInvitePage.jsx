/*
  ACCEPT AN EMAILED LINK (public page, route /accept-invite?token=...)

  Two kinds of link, same three steps:
    invite     a new admin:       choose a password, set up the authenticator, save the backup codes
    reset_2fa  an existing admin: confirm your password, set up the authenticator again, save the backup codes
  Nobody is signed in on this page, so every call passes { auth: false }. The token in the address is the credential.
  The backend refuses a used, expired, revoked or cancelled (5 wrong tries) link with 410, and the page says so.
*/
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../shared/api/client.js';
import { passwordStrength } from '../auth/passwordStrength.js';
import PasswordInput from '../account/PasswordInput.jsx';
import { roleLabel } from './adminsLabels.js';
import { downloadBackupCodes, warnIfUnsaved } from './backupCodes.js';
import './admins.css';

const NOAUTH = { auth: false };
const groupKey = (s) => String(s).replace(/(.{4})/g, '$1 ').trim();

export default function AcceptInvitePage() {
  const [sp] = useSearchParams();
  const token = sp.get('token') || '';
  return <InviteSetup key={token} token={token} />;
}

function InviteSetup({ token }) {
  const navigate = useNavigate();
  const base = `/auth/invite/${encodeURIComponent(token)}`;

  const [step, setStep] = useState(token ? 'checking' : 'invalid'); // checking | invalid | password | authenticator | codes
  const [info, setInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState([]);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isReset = info?.kind === 'reset_2fa';
  const strength = useMemo(() => passwordStrength(password), [password]);

  // Only attach the browser warning while unrecoverable codes are visible.
  useEffect(() => warnIfUnsaved(step, saved), [step, saved]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api.get(base, undefined, NOAUTH)
      .then(({ data }) => { if (!cancelled) { setInfo(data); setStep('password'); } })
      .catch(() => { if (!cancelled) setStep('invalid'); });
    return () => { cancelled = true; };
  }, [token, base]);

  function fail(err) {
    if (err.status === 410) { setStep('invalid'); return; }
    setError(err.message || 'Something went wrong. Try again.');
  }

  async function start(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`${base}/start`, { password }, NOAUTH);
      setSetup(data); setCode(''); setStep('authenticator');
    } catch (err) { fail(err); } finally { setBusy(false); }
  }

  async function complete(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`${base}/complete`, { code: code.replace(/\s/g, '') }, NOAUTH);
      setCode(''); setSaved(false); setNotice('');
      setCodes(data.backupCodes); setPassword(''); setConfirm(''); setSetup(null); setStep('codes');
    } catch (err) { fail(err); } finally { setBusy(false); }
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setNotice('Copied. Save your codes in a private place.');
    } catch {
      setNotice('Copy is unavailable. Select the codes or download the file.');
    }
  }

  function downloadCodes() {
    try {
      downloadBackupCodes(codes);
      setNotice('Download requested. Check the file before confirming.');
    } catch {
      setNotice('Download is unavailable. Copy the codes instead.');
    }
  }

  const canStart = isReset ? password.length > 0 : strength.ok && password === confirm;

  return (
    <main className="acc-invite">
      <section className="card acc-invite__card" aria-live="polite">
        {step === 'checking' && <p>Checking your link…</p>}

        {step === 'invalid' && (
          <>
            <h1>This link is not valid</h1>
            <p>It may have been used already, expired (links last 48 hours), been cancelled, or been replaced by a newer one. Ask a Super Admin to send you a new link.</p>
            <button type="button" className="btn" onClick={() => navigate('/login', { replace: true })}>Go to sign in</button>
          </>
        )}

        {step === 'password' && (
          <form onSubmit={start} noValidate>
            <h1>{isReset ? 'Set up 2-step verification again' : 'Welcome to Share-Ride Admin'}</h1>
            <p>
              {isReset
                ? <>Your 2-step verification was reset. Confirm your password for <strong>{info.email}</strong>, then set up your authenticator again.</>
                : <>You were invited as <strong>{roleLabel(info.role)}</strong> with <strong>{info.email}</strong>. Choose a password, then set up 2-step verification.</>}
            </p>
            {isReset ? (
              <PasswordInput id="inv-pw" label="Your current password" value={password} onChange={setPassword} autoComplete="current-password" />
            ) : (
              <>
                <PasswordInput id="inv-pw" label="Choose a password (12 or more characters)" value={password} onChange={setPassword} autoComplete="new-password" describedBy="inv-strength" />
                <p id="inv-strength" className="adm-muted" aria-live="polite">{strength.label && `Strength: ${strength.label}`}{strength.note ? `. ${strength.note}` : ''}</p>
                <PasswordInput id="inv-confirm" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" invalid={confirm.length > 0 && confirm !== password} />
                {confirm.length > 0 && confirm !== password && <p className="adm-error" role="alert">The passwords do not match.</p>}
              </>
            )}
            {error && <p className="adm-error" role="alert">{error}</p>}
            <div className="adm-actions"><button type="submit" className="btn btn--primary" disabled={!canStart || busy}>{busy ? 'Checking…' : 'Continue'}</button></div>
          </form>
        )}

        {step === 'authenticator' && setup && (
          <form onSubmit={complete} noValidate>
            <h1>Set up your authenticator</h1>
            <ol className="acc-invite__steps">
              <li>Open an authenticator app (for example Google Authenticator or Microsoft Authenticator).</li>
              <li>Scan this code, or choose "Enter a setup key" and type the key below it.</li>
              <li>Type the 6-digit code the app shows.</li>
            </ol>
            <img className="acc-invite__qr" src={setup.qrDataUrl} alt="QR code for your authenticator app" width="180" height="180" />
            <p className="adm-muted">Setup key: <code className="adm-link">{groupKey(setup.secret)}</code></p>
            <label className="adm-form-label">6-digit code
              <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            {error && <p className="adm-error" role="alert">{error}</p>}
            <div className="adm-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => { setError(''); setStep('password'); }}>Back</button>
              <button type="submit" className="btn btn--primary" disabled={code.replace(/\s/g, '').length !== 6 || busy}>{busy ? 'Checking…' : 'Finish setup'}</button>
            </div>
          </form>
        )}

        {step === 'codes' && (
          <>
            <h1>Save your backup codes</h1>
            <p>{isReset ? 'Your authenticator is set up again.' : 'Your account is ready.'} If you lose your phone, each code below can be used once instead of the 6-digit code. They are shown <strong>only now</strong>.</p>
            <ul className="acc-invite__codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
            <div className="adm-actions acc-invite__tools">
              <button type="button" className="btn" onClick={copyCodes}>Copy all codes</button>
              <button type="button" className="btn" onClick={downloadCodes}>Download .txt</button>
            </div>
            {notice && <p role="status" className="adm-muted">{notice}</p>}
            {!saved && (
              <p role="alert" className="acc-invite__warning">
                Save these codes before leaving. You cannot view them again.
                Keep the text file private and remove it from shared devices.
              </p>
            )}
            <label className="adm-check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved these codes somewhere safe</label>
            <div className="adm-actions"><button type="button" className="btn btn--primary" disabled={!saved} onClick={() => navigate('/login', { replace: true })}>Go to sign in</button></div>
          </>
        )}
      </section>
    </main>
  );
}

