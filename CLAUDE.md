# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

The guidelines above cover layout, style, base commands and PR conventions. The rest of this file covers what is not obvious from them.

## Commands

There is no root `package.json`; run everything from `backend/` or `frontend/`.

```bash
# backend/
npx vitest run tests/users.test.js              # one test file
npx vitest run tests/users.test.js -t "mask"    # tests matching a name
npm run seed:users                              # also seed:rides; both refuse unless the DB name ends in _dev
node scripts/seed-admin.js <email> "<name>" <role> "<password>"   # first admin (there is no sign-up); prints the 2FA setup

# frontend/
node --test tests/p24BackupCodes.test.mjs       # one test file (there is no npm test script)
```

`npm run lint` in `frontend/` already reports errors on a clean checkout (mostly `react-hooks/set-state-in-effect`). Compare against that baseline rather than expecting zero.

Backend tests import `app` without starting the server or connecting to a database: `src/app.js` only listens when it is the entry point. Tests stub Mongoose model methods with `vi.spyOn`, so changing a query chain (`.sort().skip().lean()`) usually means updating its fake chain too.

## Running locally

- **Without auth:** set `DEV_BYPASS_AUTH=true` with `NODE_ENV=development` in the backend and `VITE_DEV_BYPASS_AUTH=true` in the frontend. The frontend then sends an `x-dev-role` header to choose the role.
- **Without a backend:** `VITE_USE_MOCKS=true` starts MSW. Mocked `/admin/me` grants full access to every role, so test role behaviour against the real backend. Unhandled requests pass through to the real API.
- **Without a database:** the backend starts when `MONGO_URL` is unset, but database-backed routes do not work.
- Ride/booking cancellation and admin invites use MongoDB transactions, which need a replica set (Atlas works; a standalone `mongod` does not).

## Page IDs

Pages are named P01 to P26 after an external design document. These IDs appear in comments, branch names, `x-page` in the API contract, and as keys in the frontend route files. `frontend/src/app/routes.js` is the lookup table.

## Backend architecture

Request flow: `src/app.js` → `authenticate` on everything under `/admin` → `src/modules/index.js` mounts the module routers → `requirePermission(area, level)` on each route. Public routes are `/health`, `/public/*`, and `/auth/*`.

- **Permissions** (`core/permissions.js`): one matrix of area × role (`super_admin`, `operations`, `safety`, `analyst`) with levels `view | suspend | send | full`. A grant can carry a `scope` (`own`, `aggregates`, `counts`, `anonymised`), exposed as `req.access.scope`. **The middleware does not apply the scope; each handler must filter its own response.** `GET /admin/me` sends the role's permissions to the frontend.
- **Auth**: 15-minute JWT access tokens tied to a `Session` document that is checked, and its 30-minute idle expiry extended, on every request. Admins must have 2FA enabled. `modules/live/live.ws.js` has its own copy of the auth check for the `/admin/live` WebSocket (token in the query string), so keep it in line with `core/auth.js`.
- **Errors**: throw `httpError(status, code, message, details)`; the handler in `app.js` formats it. Errors without a `status` become a generic 500 with an `ERR-xxxxxxxx` ID that is also logged.
- **Audit** (`core/audit.js`): call `auditLog` for every sensitive action, using a name listed in `core/auditActions.js` (add new ones there). It swallows failures by default; pass `strict: true` when the action must not proceed unaudited, and `session` inside a transaction. The audit collection is append-only, enforced by model hooks.
- **Private data**: responses are built field by field with `core/mask.js` helpers, never by returning raw documents. User queries select only `USER_PUBLIC_FIELDS`. Unmasked values are returned only through `revealFields` in `core/reveal.js`, which requires a reason and audits first. Analytics hides groups smaller than 5.
- **Concurrency**: editable records have a `version` that clients send back; a mismatch is a 409 `CONFLICT`.
- **Cancellation**: `modules/rides/cancellation.js` updates the booking, segment seats, ride seat count and audit entry in one transaction, and queues notices in `booking.notificationsSent`. `notification.worker.js` later publishes queued notices to RabbitMQ, and only runs if `RABBITMQ_URL` is set.
- **Time**: stored and sent in UTC; day boundaries are Asia/Colombo (UTC+5:30).

`docs/internal-identity-api.md` describes an agreed API for reading users from a separate Identity service. It is not implemented here yet: `modules/users` still reads the `users` collection directly.

## Frontend architecture

Adding a page takes three steps, all in `src/app/`:

1. An entry in `APP_ROUTES` in `routes.js` (URL, title, and sidebar `group`/`icon`).
2. An entry in `ROUTE_PERMISSIONS` in `routes.js`, using an area from the backend matrix. A missing entry renders a 403; `null` means any signed-in admin.
3. The component in `PAGES` in `pageRegistry.js`. Unregistered pages render a placeholder.

`ROUTE_PERMISSIONS`, not the `roles` arrays in `APP_ROUTES`, decides access and sidebar visibility.

- **API calls** go through `api` in `shared/api/client.js`, which handles tokens, a single shared refresh on 401, and discarding responses from a previous session. It returns the full body (`{ data, meta }`) and throws `ApiError`.
- **List pages** combine `useListUrlState` (tab, search and filters in the URL; personal-looking searches are kept out of it) with `useListQuery` (fetching, paging, sorting, auto-refresh), whose `tableProps` spread into `DataTable`. Define the filter `FIELDS` array outside the component.
- **Mocks** only take effect once spread into `src/mocks/handlers.js`. `audit.handlers.js` and `system.handlers.js` exist but are not registered.
- Shared UI is exported from `shared/components/index.js`.

## API contract

`docs/api-contract.yaml` is the source of truth between the two packages, and its `info.description` holds the conventions for response shapes, error codes, list parameters and ID prefixes. It also describes planned endpoints, so an entry there does not mean the route exists.
