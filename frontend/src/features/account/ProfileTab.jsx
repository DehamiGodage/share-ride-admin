import { useState } from 'react';
import { api } from '../../shared/api/client.js';
import { useToast } from '../../shared/components';
import { formatDateTime } from '../../shared/utils/format.js';

const ROLE_LABELS = {
  super_admin: 'Super Admin',
  operations: 'Operations Admin',
  safety: 'Safety & Support',
  analyst: 'Analyst',
};

const ALERTS = [
  { key: 'sos', label: 'SOS alerts', hint: 'Email me when an SOS alert is raised.' },
  { key: 'newApplications', label: 'New driver applications', hint: 'Email me when a driver application is submitted.' },
  { key: 'reportsAssigned', label: 'Reports assigned to me', hint: 'Email me when a report is assigned to me.' },
  { key: 'systemAlerts', label: 'System alerts', hint: 'Email me when a service or dependency has a problem.' },
];

const TIME_ZONES = [{ value: 'Asia/Colombo', label: 'Asia/Colombo (UTC+05:30)' }];
const LANGUAGES = [{ value: 'en', label: 'English' }];

// One PATCH /admin/account call with its own busy and error state
function useSaver(onChange) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (patch, message) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch('/admin/account', patch);
      onChange(data);
      toast.success(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error };
}

function NameCard({ account, onChange }) {
  const [name, setName] = useState(account.name);
  const { save, busy, error } = useSaver(onChange);
  const trimmed = name.trim();
  const valid = trimmed.length >= 2 && trimmed.length <= 80;
  const dirty = trimmed !== account.name;

  return (
    <section className="card acc-card" aria-labelledby="acc-profile">
      <h2 id="acc-profile">Profile</h2>
      <p className="acc-card__hint">Your name appears in the audit log next to every action you take.</p>
      <form className="acc-form" onSubmit={(e) => { e.preventDefault(); if (valid && dirty) save({ name: trimmed }, 'Profile saved.'); }}>
        <div className="acc-field">
          <label htmlFor="acc-name">Name</label>
          <input id="acc-name" className="acc-input" value={name} maxLength={80} autoComplete="name"
            aria-invalid={!valid} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="acc-field">
          <label htmlFor="acc-email">Email</label>
          <input id="acc-email" className="acc-input" value={account.email} readOnly aria-describedby="acc-email-hint" />
          <span id="acc-email-hint" className="acc-note">Your email is your sign-in name and cannot be changed here.</span>
        </div>
        <dl className="acc-facts">
          <dt>Role</dt><dd>{ROLE_LABELS[account.role] || account.role}</dd>
          <dt>Last sign-in</dt><dd>{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : '–'}</dd>
        </dl>
        {!valid && <p className="acc-error" role="alert">Name must be 2 to 80 characters.</p>}
        {error && <p className="acc-error" role="alert">{error}</p>}
        <div className="acc-actions">
          <button type="submit" className="btn btn--primary" disabled={!dirty || !valid || busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  );
}

function AlertsCard({ account, onChange }) {
  const [prefs, setPrefs] = useState(account.alertPreferences);
  const { save, busy, error } = useSaver(onChange);
  const dirty = ALERTS.some((a) => prefs[a.key] !== account.alertPreferences[a.key]);

  return (
    <section className="card acc-card" aria-labelledby="acc-alerts">
      <h2 id="acc-alerts">Alert emails</h2>
      <p className="acc-card__hint">Choose which events are also sent to your email. Alerts always appear in the panel.</p>
      <form className="acc-form" onSubmit={(e) => { e.preventDefault(); save({ alertPreferences: prefs }, 'Alert preferences saved.'); }}>
        {ALERTS.map((a) => (
          <label className="acc-check" key={a.key}>
            <input type="checkbox" checked={Boolean(prefs[a.key])}
              onChange={(e) => setPrefs((p) => ({ ...p, [a.key]: e.target.checked }))} />
            <span>{a.label}<small>{a.hint}</small></span>
          </label>
        ))}
        {error && <p className="acc-error" role="alert">{error}</p>}
        <div className="acc-actions">
          <button type="submit" className="btn btn--primary" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  );
}

function RegionalCard({ account, onChange }) {
  const [timeZone, setTimeZone] = useState(account.timeZone);
  const [language, setLanguage] = useState(account.language);
  const { save, busy, error } = useSaver(onChange);
  const dirty = timeZone !== account.timeZone || language !== account.language;

  return (
    <section className="card acc-card" aria-labelledby="acc-region">
      <h2 id="acc-region">Time zone and language</h2>
      <p className="acc-card__hint">Sinhala and Tamil will be added later.</p>
      <form className="acc-form" onSubmit={(e) => { e.preventDefault(); save({ timeZone, language }, 'Settings saved.'); }}>
        <div className="acc-field">
          <label htmlFor="acc-tz">Time zone</label>
          <select id="acc-tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {TIME_ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
          </select>
        </div>
        <div className="acc-field">
          <label htmlFor="acc-lang">Language</label>
          <select id="acc-lang" value={language} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </div>
        {error && <p className="acc-error" role="alert">{error}</p>}
        <div className="acc-actions">
          <button type="submit" className="btn btn--primary" disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </section>
  );
}

export default function ProfileTab({ account, onChange }) {
  return (
    <div className="acc-stack">
      <NameCard account={account} onChange={onChange} />
      <AlertsCard account={account} onChange={onChange} />
      <RegionalCard account={account} onChange={onChange} />
    </div>
  );
}