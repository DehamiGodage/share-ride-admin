/*
  P22 AUDIT LOG: wording and small helpers (no React here, so they are easy to test).

  The backend stores action names like "user.suspend". The page shows a plain sentence next to the code
  so an admin does not have to know the code.
*/

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  operations: 'Operations Admin',
  safety: 'Safety Admin',
  analyst: 'Analyst',
};

// Action name -> what happened, in the past tense. Keep in step with backend/src/core/auditActions.js.
export const ACTION_LABELS = {
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.logout': 'Signed out',
  'auth.password_reset': 'Reset password',
  'account.update': 'Updated own profile',
  'account.password_change': 'Changed own password',
  'account.2fa_change': 'Changed own authenticator',
  'account.backup_codes_regenerate': 'Generated new backup codes',
  'account.session_revoke': 'Signed out a device',
  'account.trusted_device_revoke': 'Removed a trusted device',
  'driver.approve': 'Approved driver',
  'driver.reject': 'Rejected driver',
  'vehicle.approve': 'Approved vehicle',
  'vehicle.reject': 'Rejected vehicle',
  'user.suspend': 'Suspended user',
  'user.reactivate': 'Reactivated user',
  'user.reveal_contact': 'Revealed private contact details',
  'document.view': 'Opened a document',
  'ride.cancel': 'Cancelled ride',
  'ride.flag': 'Flagged ride',
  'booking.force_cancel': 'Force-cancelled booking',
  'report.resolve': 'Resolved report',
  'report.dismiss': 'Dismissed report',
  'rating.hide': 'Hid rating',
  'config.update': 'Changed a setting',
  'live.break_glass': 'Opened exact live positions (break-glass)',
  'admin.invite': 'Invited an admin',
  'role.change': 'Changed an admin role',
  'audit.export': 'Exported the audit log',
  'system.alert_ack': 'Acknowledged a system alert',
};

export const GROUP_LABELS = {
  auth: 'Sign-in and security',
  account: 'My account',
  driver: 'Drivers',
  vehicle: 'Vehicles',
  user: 'Users',
  document: 'Documents',
  ride: 'Rides',
  booking: 'Bookings',
  report: 'Reports',
  rating: 'Ratings',
  config: 'Settings',
  live: 'Live map',
  admin: 'Admin accounts',
  role: 'Roles',
  audit: 'Audit log',
  system: 'System',
};

export const TARGET_LABELS = {
  user: 'user',
  driver_application: 'driver application',
  vehicle: 'vehicle',
  ride: 'ride',
  booking: 'booking',
  report: 'report',
  rating: 'rating',
  setting: 'setting',
  admin: 'admin',
  audit_log: 'audit log',
  system_alert: 'system alert',
  document: 'document',
  session: 'session',
};

export const groupOf = (action) => String(action || '').split('.')[0];
export const actionLabel = (action) => ACTION_LABELS[action] || action;
export const targetLabel = (type) => TARGET_LABELS[type] || String(type || '').replace(/_/g, ' ');

// One line for the "Summary" column.
export function describeEntry(e) {
  const verb = actionLabel(e.action);
  const revealed = Array.isArray(e.after?.revealed) ? e.after.revealed : null;
  let text = verb;
  if (e.targetId) text += ` · ${e.targetType ? `${targetLabel(e.targetType)} ` : ''}${e.targetId}`;
  if (revealed?.length) text += ` (${revealed.join(', ')})`;
  if (e.result === 'failure') text += ' · failed';
  return text;
}

// Date inputs give "2026-11-25". The page works in Sri Lanka time (+05:30), so "25 Nov" means that whole local day,
// not the UTC day. The backend takes these as exact moments.
export function dayRange(from, to) {
  return {
    from: from ? `${from}T00:00:00+05:30` : '',
    to: to ? `${to}T23:59:59.999+05:30` : '',
  };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function formatValue(v) {
  if (v === undefined) return null; // the field did not exist on that side
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

// Before and after side by side. Returns null when either side is not a plain object
// (then the page shows the raw JSON instead).
export function diffRows(before, after) {
  if (before == null && after == null) return [];
  const b = before == null ? {} : before;
  const a = after == null ? {} : after;
  if (!isPlainObject(b) || !isPlainObject(a)) return null;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].sort();
  return keys.map((key) => {
    const bv = formatValue(b[key]);
    const av = formatValue(a[key]);
    return { key, before: bv, after: av, changed: bv !== av };
  });
}

// Saves text as a file in the browser (used for the CSV export).
export function saveTextFile(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
