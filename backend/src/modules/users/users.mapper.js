/*
  USERS MODULE: MAPPER

  Turns a user record from the database into the SAFE object sent to the browser.
  Used by the list (P04, users.routes.js) and the detail page (P05, userDetail.routes.js),
  so both always mask the same way.

  It lives in its own file so the two route files don't need to import each other.
*/
import { maskEmail, maskMobile } from '../../core/mask.js'; // hides private contact data

/*
  isSuspendedNow: is this user suspended at this moment?
    - status 'suspended' with no end date            -> yes (permanent)
    - status 'suspended' with an end date still ahead -> yes
    - status 'suspended' but the end date has passed  -> NO: a temporary suspension ends by itself,
                                                         nobody has to click Reactivate
    - anything else (including no status saved)       -> no
  The list filters (users.routes.js) use the same rule, so the page and the filters agree.
*/
export function isSuspendedNow(u, now = Date.now()) {
  if (u.status !== 'suspended') return false;
  return !u.suspendedUntil || new Date(u.suspendedUntil).getTime() > now;
}

/*
  toListItem: turns ONE database record into the object sent to the browser.

  PRIVACY: we build a brand-new object, field by field. Anything not listed here
  (for example a password hash or an OTP code) can never reach the browser,
  even if the database returned it. Email and mobile are always masked:
    nimal.perera.1@example.com  ->  n***@example.com
    +94791000000                ->  +94 79 *** 0000
  The full values are only shown through the audited reveal route (POST /admin/users/:id/reveal).

*/
export function toListItem(u, now = Date.now()) {
  const suspended = isSuspendedNow(u, now);
  return {
    id: String(u._id),                        // MongoDB's id, as text
    name: u.name,
    photoUrl: u.profilePhotoUrl || null,      // null = the page shows initials instead
    email: maskEmail(u.email),                // masked
    mobile: maskMobile(u.mobile),             // masked
    roles: [u.role],                          // the contract expects a list: ['driver']
    // The status as it is NOW (see isSuspendedNow). Users created by the mobile app before the
    // admin panel existed have no status saved, so they count as active.
    status: suspended ? 'suspended' : 'active',
    suspendedUntil: suspended ? u.suspendedUntil ?? null : null, // null = permanent (or not suspended)
    // authProvider missing on older users: they signed up with email + password
    emailVerified: Boolean(u.emailVerified),  // always true/false, never undefined
    authProvider: u.authProvider ?? 'local',  // 'local' (email + password) or 'google'
    gender: u.gender ?? null,
    joinedAt: u.createdAt,                    // when the account was created
    version: u.version ?? 0,                  // used later to detect two admins editing at once
  };
}