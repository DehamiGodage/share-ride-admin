/*
  SUSPEND DIALOG (used on P05 User detail)

  Asks the admin for everything POST /admin/users/:id/suspend needs:
    - a reason (chosen from a list, with optional details). The backend needs 5+ characters
      and stores it in the audit log.
    - how long: 1, 7 or 30 days, until a chosen date, or permanently

  It looks and behaves like the team's shared ConfirmDialog (same "kit-dialog" styles, Esc to
  cancel), but that one only has a reason box, so suspend gets its own dialog with a duration.

  Not shown yet: "notify the user" and "cancel upcoming rides". The backend accepts them, but
  the Notifications and Rides modules don't carry them out yet, so a tick box would make admins
  think something happened that didn't. Add them here when those modules are ready.
*/

import { useEffect, useRef, useState } from 'react';

const DAY = 24 * 60 * 60 * 1000;
const MAX_DAYS = 365; // same limit as the backend

// Reasons the admin picks from. Each is long enough for the backend's 5-character minimum.
const SUSPEND_REASONS = [
  'Repeated no-shows',
  'Abusive or threatening behaviour',
  'Fake or misleading profile details',
  'Safety incident under investigation',
  'Payment or fraud concern',
];

// How long. "days" = number of days from now; 'date' = pick a date; null = permanent.
const DURATIONS = [
  { key: '1', label: '1 day', days: 1 },
  { key: '7', label: '7 days', days: 7 },
  { key: '30', label: '30 days', days: 30 },
  { key: 'date', label: 'Until a date' },
  { key: 'permanent', label: 'Permanently' },
];

// A date as YYYY-MM-DD in Sri Lanka time (for the date picker's min and max)
const colomboDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });

/*
  Works out the "until" value to send, or null for permanent.
  Called only when Suspend is clicked, so "7 days" means 7 days from that moment.
  A picked date means "until the END of that day in Sri Lanka" (23:59:59 +05:30).
*/
function untilFor(durationKey, pickedDate) {
  if (durationKey === 'permanent') return null;
  if (durationKey === 'date') return new Date(`${pickedDate}T23:59:59+05:30`).toISOString();
  const d = DURATIONS.find((x) => x.key === durationKey);
  return new Date(Date.now() + d.days * DAY).toISOString();
}

export default function SuspendDialog({ open, userName, onConfirm, onCancel }) {
  const ref = useRef(null);
  const [option, setOption] = useState('');        // chosen reason
  const [details, setDetails] = useState('');      // optional extra text
  const [duration, setDuration] = useState('7');   // default: 7 days
  const [pickedDate, setPickedDate] = useState(''); // for "Until a date"
  // Earliest and latest date the picker allows (tomorrow to 365 days ahead), worked out each
  // time the dialog opens, so they are right even if the page stays open overnight
  const [range, setRange] = useState({ min: '', max: '' });

  // Open and close the native <dialog>. showModal() traps keyboard focus inside the dialog
  // and dims the page behind it. Fields start empty each time it opens.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setOption('');
      setDetails('');
      setDuration('7');
      setPickedDate('');
      setRange({ min: colomboDay(Date.now() + DAY), max: colomboDay(Date.now() + MAX_DAYS * DAY) });
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  // The reason sent to the backend, e.g. "Repeated no-shows: three in one week"
  const reason = [option, details.trim()].filter(Boolean).join(': ');
  // A picked date must be inside the allowed range (typing in the box can bypass min/max)
  const dateOk = duration !== 'date' || (pickedDate && pickedDate >= range.min && pickedDate <= range.max);
  // Ready when a reason is chosen and the duration is complete
  const ready = Boolean(option) && dateOk;

  return (
    <dialog
      ref={ref}
      className="kit-dialog"
      aria-labelledby="sd-title"
      // Esc key: treat as Cancel
      onCancel={(e) => {
        e.preventDefault();
        onCancel?.();
      }}
    >
      <div className="kit-dialog__body">
        <h2 id="sd-title">Suspend {userName}</h2>
        <p>
          The user can't sign in or use the app while suspended. This is recorded in the audit log
          with your name and reason.
        </p>

        <label htmlFor="sd-reason">Reason (required)</label>
        <select id="sd-reason" value={option} onChange={(e) => setOption(e.target.value)}>
          <option value="">Choose a reason</option>
          {SUSPEND_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>

        <label htmlFor="sd-details">Details (optional)</label>
        <textarea
          id="sd-details"
          rows={3}
          maxLength={400}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="e.g. Three no-shows reported this week"
        />

        {/* Duration as radio buttons inside a fieldset, so screen readers announce the group */}
        <fieldset className="sd__duration">
          <legend>How long</legend>
          {DURATIONS.map((d) => (
            <label key={d.key} className="sd__radio">
              <input
                type="radio"
                name="sd-duration"
                value={d.key}
                checked={duration === d.key}
                onChange={() => setDuration(d.key)}
              />
              {d.label}
            </label>
          ))}
        </fieldset>

        {duration === 'date' && (
          <>
            <label htmlFor="sd-date">Suspended until the end of</label>
            <input
              id="sd-date"
              type="date"
              min={range.min}
              max={range.max}
              value={pickedDate}
              onChange={(e) => setPickedDate(e.target.value)}
            />
          </>
        )}
        {duration === 'permanent' && (
          <p className="sd__warn">A permanent suspension lasts until an admin reactivates the user.</p>
        )}
      </div>

      <div className="kit-dialog__actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button
          type="button"
          className="btn btn--danger"
          disabled={!ready}
          onClick={() => onConfirm?.({ reason, until: untilFor(duration, pickedDate) })}
        >
          Suspend
        </button>
      </div>
    </dialog>
  );
}