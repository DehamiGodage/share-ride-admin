/*
  P05 USER DETAIL PAGE (route /users/:id)

  Opens when an admin clicks a row on the Users list (P04). Shows:
    - a header: name, status, role, join date
    - a profile card with every field the admin may see. Email, mobile and date of birth are
      MASKED, each with its own "Reveal" button
    - an internal notes panel (read, and add a new note)
    - Suspend / Reactivate buttons in the header
    - an account activity timeline (UserActivity.jsx)

  Backend endpoints (backend/src/modules/users/userDetail.routes.js):
    GET  /admin/users/:id          the masked profile
    POST /admin/users/:id/reveal   one field in full, with a reason (written to the audit log)
    GET  /admin/users/:id/notes    notes, newest first
    POST /admin/users/:id/notes    add a note
    POST /admin/users/:id/suspend      suspend (reason, duration, version)   (userStatus.routes.js)
    POST /admin/users/:id/reactivate   reactivate (reason, version)

  Who sees what (team permission matrix):
    Super Admin, Operations   everything, including Reveal, Add note, Suspend and Reactivate
    Safety                    the profile and notes, Suspend and Reactivate; no Reveal, no Add note
  The buttons are hidden for roles that can't use them. The BACKEND still checks every request,
  so hiding a button is only for a cleaner screen, not the actual protection.

  PRIVACY:
    - Reveal shows ONE field at a time (only what's needed), and asks for a reason first.
    - A revealed value is kept only in this page's memory, never saved in the browser.
      It hides itself again after 60 seconds, and is gone when the admin leaves the page.
    - The admin is told the reveal was recorded in the audit log.

  "version" (stale-data protection):
    Suspend and Reactivate send back the user's version number. If another admin changed the
    user after this page loaded, the backend answers 409 CONFLICT. The page then says so and
    loads the user again, so the admin sees the current state before trying again.
*/

// React hooks: useState = remember a value, useEffect = run code after showing the page
import { useEffect, useState } from 'react';
// useParams = read :id from the address, Link = a link to another page in the app
import { Link, useParams } from 'react-router-dom';
// The shared API helper (adds the sign-in token and turns errors into ApiError)
import { api } from '../../shared/api/client.js';
// The signed-in admin and the can(area, level) permission check
import { useAuth } from '../../app/AuthContext.jsx';
// Shared components made by Member 1, so this page looks like the rest of the app
import {
  ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton, StatusChip, Timeline, useToast,
} from '../../shared/components';
// Date formatting in Sri Lanka time (Asia/Colombo)
import { formatDate, formatDateTime } from '../../shared/utils/format.js';
// Suspend dialog with a duration (the shared ConfirmDialog only has a reason box)
import SuspendDialog from './SuspendDialog.jsx';
// Account activity timeline card (GET /admin/users/:id/activity)
import UserActivity from './UserActivity.jsx';
import './userDetail.css';

const REVEAL_SECONDS = 60; // how long a revealed value stays on screen
const NOTE_MAX = 1000;     // same limit as the backend

// The three masked fields, with the label shown on the page
const REVEAL_LABELS = { email: 'email', mobile: 'mobile number', dateOfBirth: 'date of birth' };

// Reasons the admin picks from (they can add details). The backend stores the reason in the audit log.
const REVEAL_REASONS = [
  'Contacting the user about a report or complaint',
  'Verifying identity for a support request',
  'Following up a safety incident',
  'Legal or police request',
];

// Reasons for reactivating (the shared ConfirmDialog asks for one before the button works)
const REACTIVATE_REASONS = [
  'Appeal accepted',
  'Suspended by mistake',
  'Issue resolved with the user',
  'Investigation closed with no action',
];

// Turns 'prefer_not_to_say' into 'Prefer not to say' for display
const pretty = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '–');

/*
  One row of the profile card: a label and its value.
  For a masked field it also shows a Reveal button (if allowed), or the revealed value with Hide.
*/
function Field({ label, value, mono = false, reveal }) {
  return (
    <div className="ud__field">
      <dt>{label}</dt>
      <dd>
        <span className={mono ? 'ud__mono' : undefined}>{reveal?.shown ?? value ?? '–'}</span>
        {reveal?.shown && (
          <>
            {/* Small note so the admin knows this view was recorded */}
            <span className="ud__revealed">Revealed · recorded in the audit log</span>
            <button type="button" className="btn ud__small" onClick={reveal.onHide}>Hide</button>
          </>
        )}
        {!reveal?.shown && reveal?.canReveal && value && (
          <button type="button" className="btn ud__small" onClick={reveal.onReveal}>
            Reveal<span className="sr-only"> {label}</span>
          </button>
        )}
      </dd>
    </div>
  );
}

export default function UserDetailPage() {
  const { id } = useParams();         // the user id from /users/:id
  const { can } = useAuth();
  const toast = useToast();

  const canReveal = can('users', 'full');   // Super Admin and Operations
  const canAddNote = can('users', 'full');
  const canChangeStatus = can('users', 'suspend'); // Super Admin, Operations, Safety

  // ---------- Loading the user and the notes ----------
  // "reloads" goes up by 1 when the admin clicks Retry, to load again.
  const [reloads, setReloads] = useState(0);
  const requestKey = `${id}#${reloads}`;
  // The last answers, remembered with the request they belong to (same pattern as P04 before
  // the shared hook existed). Still loading = the answer is not for the current request yet.
  const [result, setResult] = useState({ key: null, user: null, notes: [], error: null });
  const loading = result.key !== requestKey;

  useEffect(() => {
    let stale = false; // ignore answers that arrive after the admin moved to another user
    Promise.all([
      api.get(`/admin/users/${id}`),
      api.get(`/admin/users/${id}/notes`),
    ])
      .then(([userRes, notesRes]) => {
        if (!stale) setResult({ key: requestKey, user: userRes.data, notes: notesRes.data, error: null });
      })
      .catch((err) => {
        if (!stale) setResult({ key: requestKey, user: null, notes: [], error: err });
      });
    return () => {
      stale = true;
    };
  }, [id, requestKey]);

  const { user, notes, error } = result;
  const reload = () => setReloads((n) => n + 1);
  // Goes up after a suspend, reactivate or reveal, so the activity timeline loads the new entry
  const [activityKey, setActivityKey] = useState(0);
  const refreshActivity = () => setActivityKey((n) => n + 1);

  // ---------- Suspend and reactivate ----------
  // Which dialog is open: 'suspend', 'reactivate' or null
  const [statusDialog, setStatusDialog] = useState(null);
  const [statusBusy, setStatusBusy] = useState(false); // stops double clicks while saving

  /*
    Sends suspend or reactivate. On success the page shows the answer (the updated user, with
    its new version). On 409 (someone else changed the user) it explains and reloads.
  */
  async function changeStatus(action, body) {
    setStatusDialog(null);
    setStatusBusy(true);
    try {
      const res = await api.post(`/admin/users/${id}/${action}`, { ...body, version: user.version });
      setResult((r) => ({ ...r, user: res.data }));
      refreshActivity();
      toast.success(action === 'suspend' ? `${user.name} is suspended.` : `${user.name} is active again.`);
    } catch (err) {
      if (err.status === 409) {
        // Either another admin changed the user, or it was already in that state
        toast.error(`${err.message} The page has been refreshed.`);
        reload();
      } else {
        toast.error(err.message || 'Could not change the status.');
      }
    } finally {
      setStatusBusy(false);
    }
  }

  // ---------- Reveal ----------
  // Which field the dialog is asking about (null = dialog closed)
  const [revealField, setRevealField] = useState(null);
  // Revealed values, e.g. { email: 'kavindi.silva.2@example.com' }. Only in memory, never saved.
  // Stored with the user id, so a value can never show up on a different user's page.
  const [revealed, setRevealed] = useState({ userId: null, values: {} });
  const shownFor = (field) => (revealed.userId === id ? revealed.values[field] : undefined);

  const hide = (field) =>
    setRevealed((r) => {
      const values = { ...r.values };
      delete values[field];
      return { ...r, values };
    });

  // Hide every revealed value again after REVEAL_SECONDS
  useEffect(() => {
    if (Object.keys(revealed.values).length === 0) return undefined;
    const timer = setTimeout(() => setRevealed({ userId: null, values: {} }), REVEAL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [revealed]);

  // Called by the dialog with the reason the admin chose (and any details)
  async function doReveal(reason) {
    const field = revealField;
    setRevealField(null);
    try {
      const res = await api.post(`/admin/users/${id}/reveal`, { fields: [field], reason });
      refreshActivity(); // the reveal is now in the audit log
      setRevealed((r) => ({
        userId: id,
        values: { ...(r.userId === id ? r.values : {}), [field]: res.data[field] ?? '–' },
      }));
    } catch (err) {
      // For example 403 (role not allowed) or 503 (audit log unavailable, so nothing was revealed)
      toast.error(err.message || 'Could not reveal this field.');
    }
  }

  // ---------- Notes ----------
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);
  // Notes added on this visit, shown on top until the next full load
  const [added, setAdded] = useState({ userId: null, notes: [] });
  const allNotes = [...(added.userId === id ? added.notes : []), ...notes];

  async function addNote(e) {
    e.preventDefault(); // stop the browser reloading the page on submit
    const text = noteText.trim();
    if (!text) return;
    setSaving(true);
    try {
      const res = await api.post(`/admin/users/${id}/notes`, { text });
      setAdded((a) => ({ userId: id, notes: [res.data, ...(a.userId === id ? a.notes : [])] }));
      setNoteText('');
      toast.success('Note added.');
    } catch (err) {
      toast.error(err.message || 'Could not save the note.');
    } finally {
      setSaving(false);
    }
  }

  // ---------- Page states ----------
  if (loading) {
    return (
      <section className="ud">
        <LoadingSkeleton lines={8} />
      </section>
    );
  }

  if (error?.status === 404) {
    return (
      <section className="ud">
        <EmptyState title="User not found" hint="This user may have been removed, or the link is wrong." />
        <p className="ud__center"><Link to="/users">← Back to Users</Link></p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="ud">
        <ErrorState message={error.message} onRetry={reload} />
      </section>
    );
  }

  // Props for the three masked fields (Reveal / Hide buttons)
  const revealProps = (field) => ({
    shown: shownFor(field),
    canReveal,
    onReveal: () => setRevealField(field),
    onHide: () => hide(field),
  });

  return (
    <section className="ud">
      <p className="ud__back"><Link to="/users">← Users</Link></p>

      {/* ---------- Header ---------- */}
      <header className="ud__head">
        <span className="ud__avatar" aria-hidden="true">{(user.name || '?').charAt(0).toUpperCase()}</span>
        <div>
          <h1>{user.name}</h1>
          <p className="ud__meta">
            <StatusChip entity="user" status={user.status} />
            <span>{user.roles.map(pretty).join(', ')}</span>
            <span>Joined {formatDate(user.joinedAt)}</span>
          </p>
        </div>

        {/* Suspend or Reactivate, depending on the current status (only for allowed roles) */}
        {canChangeStatus && (
          <div className="ud__actions">
            {user.status === 'suspended' ? (
              <button type="button" className="btn btn--primary" disabled={statusBusy}
                onClick={() => setStatusDialog('reactivate')}>
                {statusBusy ? 'Saving…' : 'Reactivate'}
              </button>
            ) : (
              <button type="button" className="btn btn--danger" disabled={statusBusy}
                onClick={() => setStatusDialog('suspend')}>
                {statusBusy ? 'Saving…' : 'Suspend'}
              </button>
            )}
          </div>
        )}
      </header>

      {/* Suspension details, only for suspended users */}
      {user.status === 'suspended' && (
        <div className="ud__alert" role="status">
          <strong>Suspended {user.suspendedUntil ? `until ${formatDate(user.suspendedUntil)}` : 'permanently'}.</strong>
          {user.suspensionReason && <span> Reason: {user.suspensionReason}</span>}
        </div>
      )}

      <div className="ud__grid">
        {/* ---------- Profile card ---------- */}
        <article className="card ud__card">
          <h2>Profile</h2>
          <dl className="ud__fields">
            <Field label="Email" value={user.email} mono reveal={revealProps('email')} />
            <Field label="Mobile" value={user.mobile} mono reveal={revealProps('mobile')} />
            <Field label="Date of birth" value={user.dateOfBirth} mono reveal={revealProps('dateOfBirth')} />
            <Field label="Gender" value={pretty(user.gender)} />
            <Field label="Sign-in method" value={user.authProvider === 'google' ? 'Google' : 'Email and password'} />
            <Field label="Email verified" value={user.emailVerified ? '✓ Yes' : '✕ No'} />
            <Field label="Joined" value={formatDateTime(user.joinedAt)} />
            <Field label="Last updated" value={user.updatedAt ? formatDateTime(user.updatedAt) : '–'} />
          </dl>
          {!canReveal && (
            <p className="ud__hint">Your role can't reveal contact details. Ask an Operations admin if you need them.</p>
          )}
        </article>

        {/* ---------- Notes ---------- */}
        <article className="card ud__card">
          <h2>Internal notes</h2>
          <p className="ud__hint">Only admins see these. Notes can't be edited or deleted.</p>

          {canAddNote && (
            <form className="ud__noteform" onSubmit={addNote}>
              <label htmlFor="ud-note">Add a note</label>
              <textarea
                id="ud-note"
                rows={3}
                maxLength={NOTE_MAX}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                aria-describedby="ud-note-help"
              />
              {/* PRIVACY: notes are not masked, so remind admins what not to write */}
              <p id="ud-note-help" className="ud__hint">
                Don't write NIC numbers, card details, full phone numbers or health information. {noteText.length}/{NOTE_MAX}
              </p>
              <button type="submit" className="btn btn--primary" disabled={saving || !noteText.trim()}>
                {saving ? 'Saving…' : 'Add note'}
              </button>
            </form>
          )}

          {allNotes.length === 0 ? (
            <p className="ud__hint">No notes yet.</p>
          ) : (
            // The shared Timeline shows: text, "author (role) · date and time"
            <Timeline
              items={allNotes.map((n) => ({
                id: n.id,
                title: n.text,
                by: [n.author?.name, n.author?.role && `(${pretty(n.author.role)})`].filter(Boolean).join(' '),
                at: n.createdAt,
              }))}
            />
          )}
        </article>
      </div>

      {/* ---------- Account activity (full width, under the two cards) ---------- */}
      <UserActivity userId={id} refreshKey={activityKey} />

      {/* ---------- Suspend dialog (reason + how long) ---------- */}
      <SuspendDialog
        open={statusDialog === 'suspend'}
        userName={user.name}
        onConfirm={({ reason, until }) => changeStatus('suspend', until ? { reason, until } : { reason })}
        onCancel={() => setStatusDialog(null)}
      />

      {/* ---------- Reactivate dialog (shared ConfirmDialog with a required reason) ----------
          Only on the page while open: the shared ConfirmDialog uses fixed ids for its fields
          (kit-reason-opt), so two of them on one page would share ids, and the Reveal dialog's
          labels would point at this dialog's hidden fields. One at a time keeps the ids unique. */}
      {statusDialog === 'reactivate' && (
        <ConfirmDialog
          open
          title={`Reactivate ${user.name}`}
          message="The user can sign in and use the app again. This is recorded in the audit log."
          confirmLabel="Reactivate"
          requireReason
          reasonOptions={REACTIVATE_REASONS}
          onConfirm={(reason) => changeStatus('reactivate', { reason })}
          onCancel={() => setStatusDialog(null)}
        />
      )}

      {/* ---------- Reveal dialog (shared ConfirmDialog with a required reason) ---------- */}
      {/* Only on the page while open, for the same reason as the Reactivate dialog */}
      {revealField && (
        <ConfirmDialog
          open
          title={`Reveal ${REVEAL_LABELS[revealField] ?? ''}`}
          message={`This is recorded in the audit log with your name and reason. The value hides again after ${REVEAL_SECONDS} seconds.`}
          confirmLabel="Reveal"
          requireReason
          reasonOptions={REVEAL_REASONS}
          onConfirm={doReveal}
          onCancel={() => setRevealField(null)}
        />
      )}
    </section>
  );
}