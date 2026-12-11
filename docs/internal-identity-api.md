# Internal Identity API (admin backend → Identity service)

**Status:** AGREED by the Identity service owner (2026-12-04).
**Callers:** the admin backend only. Not exposed to the app or the internet.
**Why:** users live only in the Identity service (`share_ride` database). The admin backend keeps its own database for admin-only data (`admin_users`, `admin_sessions`, `audit_logs`, `user_notes`) and reads or changes users only through this API.

## 1. Security

Every request MUST carry these headers:

| Header           | Purpose                                                              |
|------------------|----------------------------------------------------------------------|
| `X-Service-Key`  | Shared secret. Compared in constant time. Missing or wrong → 401.    |
| `X-Request-Id`   | UUID for tracing. Identity logs it.                                  |
| `X-Acting-Admin` | Id of the admin who triggered the call. For LOGGING ONLY. Never used for authorization. |

Rules:

- The API is reachable only on the internal network. Block `/internal` at the gateway or reverse proxy.
- The key is long and random (32+ bytes). Identity accepts two keys at once (`INTERNAL_KEYS=new,old`) so the key can be rotated with no downtime.
- Identity never logs full email, mobile or date of birth.
- Real values leave Identity only through `POST /internal/users/:id/contact`. The admin backend masks everything again and only the audited reveal route can send real values to the browser.
- The admin backend uses timeouts (5 seconds by default). If Identity is down or slow, the admin shows a 503 `IDENTITY_UNAVAILABLE`.

## 2. Error format

All errors use one shape:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "The user was changed by someone else.",
    "details": { "currentVersion": 4 }
  }
}
```

`details` is optional.

| Status | Code examples                | Meaning                                         |
|--------|------------------------------|-------------------------------------------------|
| 400    | `BAD_QUERY`, `BAD_BODY`      | Invalid parameters or body                      |
| 401    | `BAD_SERVICE_KEY`            | Missing or wrong service key                    |
| 404    | `USER_NOT_FOUND`             | User does not exist                             |
| 409    | `VERSION_CONFLICT`           | The version sent is not the current version     |
| 5xx    |                              | Identity failure (admin backend shows a 503)    |

## 3. Endpoints

### 3.1 GET /internal/users

List users.

Query parameters (all optional):

| Param          | Values                                                                 |
|----------------|------------------------------------------------------------------------|
| `role`         | `passenger` or `driver`                                                |
| `status`       | Account status: `active` or `suspended` (separate from driver verification status) |
| `gender`       | `male`, `female` or `prefer_not_to_say`                                |
| `joinedFrom`   | UTC ISO instant (inclusive)                                            |
| `joinedTo`     | UTC ISO instant (inclusive)                                            |
| `tab`          | `all`, `passengers`, `drivers`, `suspended`, `new`                     |
| `nameContains` | Partial, case-insensitive name search                                  |
| `email`        | EXACT match only (full email)                                          |
| `mobile`       | EXACT match only (full mobile number)                                  |
| `sort`         | `createdAt`, `-createdAt`, `name`, `-name` (default `-createdAt`)      |
| `page`         | Default 1                                                              |
| `limit`        | Default 20, maximum 100                                                |

Rules:

- Use at most ONE of `nameContains`, `email`, `mobile`. More than one → 400 `BAD_QUERY`.
- `tab=new` means users who joined in the last 7 days.
- The admin backend validates and converts dates before calling (Sri Lanka calendar days become UTC instants), so Identity only receives UTC instants.

Response 200:

```json
{
  "data": [
    {
      "id": "665f1c2e9a1b2c3d4e5f6a7b",
      "name": "Nimal Perera",
      "emailMasked": "n****@gmail.com",
      "mobileMasked": "+94 ***** 4521",
      "role": "driver",
      "status": "active",
      "createdAt": "2026-11-01T08:30:00.000Z",
      "version": 3
    }
  ],
  "meta": {
    "total": 128,
    "page": 1,
    "limit": 20,
    "counts": { "all": 128, "passengers": 90, "drivers": 38, "suspended": 4, "new": 12 }
  }
}
```

- `meta.total` is the number of users matching the current filters.
- `meta.counts` are the 5 tab counts for the whole user base, returned in the same call.
- Lists contain masked values only.

### 3.2 GET /internal/users/:id

One user, including `version`.

Response 200:

```json
{
  "data": {
    "id": "665f1c2e9a1b2c3d4e5f6a7b",
    "name": "Nimal Perera",
    "emailMasked": "n****@gmail.com",
    "mobileMasked": "+94 ***** 4521",
    "gender": "male",
    "dateOfBirthMasked": "****",
    "role": "driver",
    "status": "active",
    "createdAt": "2026-11-01T08:30:00.000Z",
    "version": 3
  }
}
```

Errors: 404 `USER_NOT_FOUND`.

### 3.3 POST /internal/users/:id/contact

Returns real values. Used only by the audited reveal in the admin backend.

Request:

```json
{ "fields": ["email", "mobile", "dateOfBirth"] }
```

Allowed fields: `email`, `mobile`, `dateOfBirth`. Unknown fields are ignored. If none are valid → 400 `BAD_FIELDS`.

Response 200 (only the requested fields):

```json
{ "email": "nimal@example.com", "mobile": "+94771234521" }
```

Errors: 400, 404.

### 3.4 POST /internal/users/:id/suspend

Request:

```json
{
  "reason": "Repeated no-shows reported by drivers",
  "version": 3,
  "until": "2026-12-31T00:00:00.000Z"
}
```

- `reason`: required, 5 to 500 characters.
- `version`: required integer, the version the admin saw.
- `until`: optional UTC ISO instant. If missing, the suspension has no end date.

Identity MUST:

1. Check `version` and update in one atomic step. If the version is not current → 409 `VERSION_CONFLICT` with `details.currentVersion`.
2. Block this user's sign-in while suspended (including after `until` is in the future).
3. Revoke the user's active sessions and refresh tokens.
4. Increase `version` by 1.

Response 200: the updated user (same shape as 3.2 without `dateOfBirthMasked` is acceptable, but the list-item shape is the minimum).

Errors: 400, 404, 409.

### 3.5 POST /internal/users/:id/reactivate

Request:

```json
{ "reason": "Appeal approved", "version": 4 }
```

Same version rule and error codes as suspend. Identity allows sign-in again and increases `version` by 1.

Response 200: the updated user.

## 4. Ids

- Identity returns its real `_id` as a string in `id`.
- The admin backend stores this string in `user_notes` and `audit_logs`. It never creates its own user ids.
- If a user is later deleted, Identity returns 404 and the admin page shows "User not found" while the notes and audit entries stay.

## 5. Later (same pattern)

- `GET /internal/drivers`, `GET /internal/drivers/:id`, `GET /internal/vehicles`, `GET /internal/vehicles/:id` for driver approval (NIC, licence, vehicle details).
- Short-lived signed URLs for NIC, licence and vehicle photos.
- Approve and reject actions with the same version check.
- Every document view is audited on the admin side.

## 6. Agreed answers (Identity owner)

1. The Identity owner implements the five internal user endpoints (3.1 to 3.5).
2. The dev instance URL and dev service key are provided once the internal API is configured.
3. The Identity owner verifies the existing suspension behaviour and implements the sign-in, authentication and session restrictions for suspended users.
4. Values match the existing Identity service: roles `passenger` and `driver`; gender `male`, `female`, `prefer_not_to_say`; account status `active` and `suspended`, kept separate from driver verification status.