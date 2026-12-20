/*
  "Invite admin": email, name and role. The person gets an email with a link that works once for 48 hours;
  there they choose a password and set up 2-step verification. The account exists only after they finish.
*/
import { useState } from 'react';
import { api } from '../../shared/api/client.js';
import { formatDateTime } from '../../shared/utils/format.js';
import FormDrawer from './FormDrawer.js';
import FormDrawer from './FormDrawer.jsx';
import { ROLES, ROLE_INFO } from './adminsLabels.js';

export default function InviteDrawer({ onClose, onInvited }) {
  const [form, setForm] = useState({ email: '', name: '', role: 'operations' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/admin/admins/invites', { email: form.email.trim(), name: form.name.trim(), role: form.role });
      setSent(data);
      onInvited();
    } catch (err) {
      setError(err.message || 'The invite could not be sent.');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <FormDrawer title="Invite sent" onClose={onClose}>
        <p>An email was sent to <strong>{sent.email}</strong>. The link works once and expires on {formatDateTime(sent.expiresAt)}.</p>
        {sent.devLink && (
          <p className="adm-note">
            Development only: no real email is sent. Use this link, or find it in the backend terminal.<br />
            <code className="adm-link">{sent.devLink}</code>
          </p>
        )}
        <div className="adm-actions"><button type="button" className="btn btn--primary" onClick={onClose}>Done</button></div>
      </FormDrawer>
    );
  }

  return (
    <FormDrawer title="Invite admin" onClose={onClose}>
      <form className="adm-form" onSubmit={submit}>
        <label>Email
          <input type="email" required autoComplete="off" value={form.email} maxLength={320} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>Full name
          <input type="text" required minLength={2} maxLength={80} autoComplete="off" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <fieldset className="adm-roles">
          <legend>Role</legend>
          {ROLES.map((r) => (
            <label key={r} className="adm-radio">
              <input type="radio" name="role" value={r} checked={form.role === r} onChange={() => setForm({ ...form, role: r })} />
              <span><strong>{ROLE_INFO[r].label}</strong><span className="adm-muted">{ROLE_INFO[r].blurb}</span></span>
            </label>
          ))}
        </fieldset>
        <p className="adm-muted">They get a link that expires in 48 hours. 2-step verification is required for every admin.</p>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <div className="adm-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Sending…' : 'Send invite'}</button>
        </div>
      </form>
    </FormDrawer>
  );
}