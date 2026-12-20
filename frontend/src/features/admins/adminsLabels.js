/*
  P24 ADMIN ACCOUNTS: wording and small helpers (no React here).
  The backend sends role keys like "super_admin" and the permission matrix; the page turns them into plain words.
*/

export const ROLES = ['super_admin', 'operations', 'safety', 'analyst'];

export const ROLE_INFO = {
  super_admin: { label: 'Super Admin', blurb: 'Full access, including admin accounts and settings.' },
  operations: { label: 'Operations Admin', blurb: 'Runs the day-to-day work: users, drivers, rides and notifications.' },
  safety: { label: 'Safety Admin', blurb: 'Handles SOS alerts, reports and suspensions, and the live map.' },
  analyst: { label: 'Analyst', blurb: 'Read-only reporting and analytics, with no personal details.' },
};
export const roleLabel = (r) => ROLE_INFO[r]?.label || r;

// Order and names follow the permission matrix in the design document (section 2).
export const AREA_LABELS = {
  dashboard: 'Dashboard',
  users: 'Users',
  driver_applications: 'Driver applications',
  drivers_vehicles: 'Drivers and vehicles',
  rides_bookings: 'Rides and bookings',
  live_map: 'Live monitoring',
  sos_reports: 'SOS and reports',
  ratings: 'Ratings and reviews',
  notifications: 'Notifications',
  pricing_rules: 'Pricing and rules',
  content_locations: 'Content and locations',
  analytics: 'Analytics',
  audit_log: 'Audit log',
  system_health: 'System health',
  admin_accounts: 'Admin accounts',
};

const SCOPE_TEXT = { own: 'own actions only', aggregates: 'totals only', counts: 'counts only', anonymised: 'anonymised' };
const ACTION_TEXT = { view: 'View', suspend: 'Suspend', send: 'Send', full: 'Full' };

// One cell of the Roles table: { text, level } where level is 'full' | 'some' | 'none'
export function permissionCell(p) {
  if (!p) return { text: 'No access', level: 'none' };
  if (p.full) return { text: 'Full', level: 'full' };
  const actions = (p.actions || []).map((a) => ACTION_TEXT[a] || a).join(', ');
  return { text: p.scope ? `${actions} (${SCOPE_TEXT[p.scope] || p.scope})` : actions, level: 'some' };
}

export const LEVEL_ICON = { full: '✓', some: '◐', none: '–' };