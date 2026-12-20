/*
  "Change role" for one admin. A reason is required and goes into the audit log.
  The backend refuses the change if it would leave fewer than two active Super Admins.
*/
import { useState } from 'react';
import { api } from '../../shared/api/client.js';
import FormDrawer from './FormDrawer.jsx';
import { ROLES, ROLE_INFO, roleLabel } from './adminsLabels.js';

export default function RoleDrawer({ admin, onClose, onChanged }) {
  const options = ROLES.filter((r) => r !== admin.role);
  const [role, setRole] = useState(options[0]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (reason.trim().length < 5) { setError('Give a reason of at least 5 characters.'); return; }
    setBusy(true);
    setError('');
    try {
      await api.patch(`/admin/admins/${admin.id}/role`, { role, reason: reason.trim() });
      onChanged(`${admin.name} is now ${roleLabel(role)}.`);
    } catch (err) {
      setError(err.message || 'The role could not be changed.');
      setBusy(false);
    }
  }

  return (
    <FormDrawer title={`Change role: ${admin.name}`} onClose={onClose}>
      <form className="adm-form" onSubmit={submit}>
        <p>Current role: <strong>{roleLabel(admin.role)}</strong></p>
        <fieldset className="adm-roles">
          <legend>New role</legend>
          {options.map((r) => (
            <label key={r} className="adm-radio">
              <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} />
              <span><strong>{ROLE_INFO[r].label}</strong><span className="adm-muted">{ROLE_INFO[r].blurb}</span></span>
            </label>
          ))}
        </fieldset>
        {admin.role === 'super_admin' && <p className="adm-note">At least two active Super Admins must remain. If this would leave fewer, the change is refused.</p>}
        <label>Reason (recorded in the audit log)
          <textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} required />
        </label>
        {error && <p className="adm-error" role="alert">{error}</p>}
        <div className="adm-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : 'Change role'}</button>
        </div>
      </form>
    </FormDrawer>
  );
}