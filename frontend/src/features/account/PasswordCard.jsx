import { useMemo, useState } from 'react';
import { api } from '../../shared/api/client.js';
import { useToast } from '../../shared/components';
import { passwordStrength } from '../auth/passwordStrength.js';
import PasswordInput from './PasswordInput.jsx';

export default function PasswordCard() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const strength = useMemo(() => passwordStrength(next), [next]);
  const mismatch = confirm.length > 0 && confirm !== next;
  const sameAsCurrent = next.length > 0 && next === current;
  const canSubmit = Boolean(current) && strength.ok && next === confirm && !sameAsCurrent && !busy;

  async function submit(e) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/admin/account/change-password', { currentPassword: current, newPassword: next });
      toast.success('Password changed. Your other sessions were signed out.');
      setCurrent(''); setNext(''); setConfirm('');
    } catch (err) {
      setError(err.message); // for example "Your current password is incorrect."
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card acc-card" aria-labelledby="acc-password">
      <h2 id="acc-password">Change password</h2>
      <p className="acc-card__hint">Use at least 12 characters. Changing it signs you out of your other devices.</p>
      <form className="acc-form" onSubmit={submit} noValidate>
        <PasswordInput id="acc-current" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordInput id="acc-new" label="New password" value={next} onChange={setNext} describedBy="acc-strength" />

        <div id="acc-strength" className={`acc-strength acc-strength--${strength.score}`} aria-live="polite">
          <div className="acc-strength__bars" aria-hidden="true">
            <span className="acc-strength__bar" /><span className="acc-strength__bar" />
            <span className="acc-strength__bar" /><span className="acc-strength__bar" />
          </div>
          <p className="acc-strength__label">
            {strength.label && `Strength: ${strength.label}`}{strength.note ? `. ${strength.note}` : ''}
          </p>
        </div>

        <PasswordInput id="acc-confirm" label="Confirm new password" value={confirm} onChange={setConfirm}
          describedBy="acc-match" invalid={mismatch} />
        <p id="acc-match" className="acc-note" role={mismatch || sameAsCurrent ? 'alert' : undefined}>
          {mismatch ? 'The passwords do not match.' : sameAsCurrent ? 'The new password must be different from the current one.' : ''}
        </p>

        {error && <p className="acc-error" role="alert">{error}</p>}
        <div className="acc-actions">
          <button type="submit" className="btn btn--primary" disabled={!canSubmit}>{busy ? 'Saving…' : 'Change password'}</button>
        </div>
      </form>
    </section>
  );
}