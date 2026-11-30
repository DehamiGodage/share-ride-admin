/*
  USERS MODULE: MAPPER

  Turns a user record from the database into the SAFE object sent to the browser.
  Used by the list (P04, users.routes.js) and the detail page (P05, userDetail.routes.js),
  so both always mask the same way.

  It lives in its own file so the two route files don't need to import each other.
*/
import { maskEmail, maskMobile } from '../../core/mask.js'; // hides private contact data

/*
  toListItem: turns ONE database record into the object sent to the browser.

  PRIVACY: we build a brand-new object, field by field. Anything not listed here
  (for example a password hash or an OTP code) can never reach the browser,
  even if the database returned it. Email and mobile are always masked:
    nimal.perera.1@example.com  ->  n***@example.com
    +94791000000                ->  +94 79 *** 0000
  The full values are only shown through the audited reveal route (POST /admin/users/:id/reveal).

*/
export function toListItem(u) {
  return {
    id: String(u._id),                        // MongoDB's id, as text
    name: u.name,
    photoUrl: u.profilePhotoUrl || null,      // null = the page shows initials instead
    email: maskEmail(u.email),                // masked
    mobile: maskMobile(u.mobile),             // masked
    roles: [u.role],                          // the contract expects a list: ['driver']
    // Users created by the mobile app before the admin panel existed have no status or
    // authProvider saved. Treat them as the defaults: active, signed up with email + password.
    status: u.status ?? 'active',             // 'active' or 'suspended'
    suspendedUntil: u.suspendedUntil ?? null, // ?? null = use null if the value is missing
    emailVerified: Boolean(u.emailVerified),  // always true/false, never undefined
    authProvider: u.authProvider ?? 'local',  // 'local' (email + password) or 'google'
    gender: u.gender ?? null,
    joinedAt: u.createdAt,                    // when the account was created
    version: u.version ?? 0,                  // used later to detect two admins editing at once
  };
}