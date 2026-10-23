# WaffleCamp API Reference

API routes consumed by the mobile app (`wafflecamp-mobile`). The contracts below describe the legacy mobile deployment (`PLAYAOS_BACKEND=legacy`), with local development at `https://local.wafflecamp.com`.

## Deployment and cutover contract

Production mobile binaries currently embed `https://wafflecamp.com`. The selected cutover keeps the Waffles frontend and existing admin/member URLs on that host. Compatible maintenance OTAs pause mobile use; independent server/database controls must protect the final import from clients that have not received them. No DNS move or replacement mobile hostname is required. See [the backend-flip runbook](../runbooks/playaos-backend-flip.md) and [write-freeze procedure](../runbooks/legacy-mobile-write-freeze.md).

`LEGACY_WRITE_FREEZE=true` on a `legacy` deployment returns uncached HTTP 503 with
`code: "LEGACY_WRITE_FREEZE"` and `Retry-After: 3600` for human APIs, including cookie-based,
anonymous and bearer requests, before handler execution. Server-action POSTs are also rejected.
Explicit cron, queue and provider-webhook paths retain their existing authentication; the telemetry
tunnel remains available. Authenticated legacy cron routes pause with 503 before any legacy work.
The six Supabase Edge Functions for account deletion, burn sync, email/photo drains, Givebutter
queues and Expo sends also reject with uncached 503 when their independently configured
`LEGACY_WRITE_FREEZE` secret is true. This stops new work, not invocations already in flight;
provider webhooks and Apple security events still need explicit ownership. The flag
does not pause the PlayaOS-backed Waffles website after the backend switch. Separately,
`MOBILE_MAINTENANCE_MODE=true` rejects member/admin API requests carrying Authorization with
HTTP 503 `MOBILE_MAINTENANCE`, on either backend. Database maintenance returns `PT503` to
direct end-user mutations; it is not activated by setting either deployment environment flag.

Three retired/one-off Supabase routes (`send-push-notification`,
`send-onesignal-notification`, `transfer-signed-pdfs`) are maintenance-only responders after
reviewed rollout: HTTP 503 `LEGACY_FUNCTION_PAUSED`, no-store, Retry-After3600; OPTIONS remains
available subject to existing gateway authentication. Clearing migration flags does not revive
them. Their former provider implementations and personal transfer mappings are not restored.

| Deployment | Base URL | Authentication |
|---|---|---|
| Historical mobile, `legacy` | The verified API host used by shipped clients; currently embedded as `https://wafflecamp.com` | Legacy Supabase access JWT in `Authorization: Bearer`; paused by independent maintenance controls during cutover |
| PlayaOS web, `playaos` | The web deployment's own origin | Adapted API routes require a PlayaOS member bearer, resolved through `/members/me`; legacy Supabase tokens are not interchangeable. Browser cookies are accepted only by adapters that explicitly opt in, with origin checking for mutations. |

When not intercepted by mobile maintenance, these mobile-only contracts on the PlayaOS **web** deployment authenticate first and then return HTTP 410 with `code: "LEGACY_MOBILE_HOST_REQUIRED"`:

- `/api/member/application` (all methods), `/api/member/dues`, `/api/member/payments`.
- `/api/member/events`, `/api/member/events/rsvp`, `/api/member/events/rsvp/[id]`.
- `/api/member/playa/art`, `/api/member/playa/events`.
- `/api/admin/applications`, `/api/admin/applications/[id]`, `/api/admin/bikes`, `/api/admin/bikes/[id]`, `/api/admin/members`, `/api/admin/notifications`.

Those routes retain their original implementation under the legacy backend when maintenance is disabled; an independent retained deployment is no longer the selected production strategy. Other member adapters (including profile, preferences, documents, shelter, and shifts) use PlayaOS member operations on the web deployment. This does not migrate installed mobile authentication or certify compatibility for every contract below. Retired web features such as rideshare, gates, MCP/OAuth consent and unsupported phone verification remain refused or hidden there.

## Authentication

On the retained **legacy** mobile deployment, all `/api/member/*` routes require a Supabase JWT from that deployment’s Supabase project.

```http
Authorization: Bearer <supabase_access_token>
```

Legacy auth helper: `getAuthenticatedUser(request)` from `@/lib/api/auth`. Returns `{ user, supabase, error }`.

Standard error shape: `{ error: string }` with appropriate HTTP status (401, 403, 404, 400, 409, 500).
Standard success shape: `T` directly via `apiSuccess()` (no wrapper).

---

## Identity

### GET /api/member/whoami

Returns role and status for client-side routing decisions.

**Response:**
```json
{
  "id": "uuid",
  "name": "string",
  "email": "string",
  "role": "applicant | member | admin",
  "status": "pending | invite_sent | interviewed | approved | rejected | waitlisted",
  "profilePhotoUrl": "string | null"
}
```

---

## Profile

### GET /api/member/profile

The response includes `profileYear` (the annual target used for the read) and
`profileBackend` (`legacy` or `playaos`). Canonical reads pin the organization active year;
legacy reads retain their server calendar-year default. PATCH accepts optional integer
`year` (1900–9999) to preserve a captured annual target across delayed saves.
Omitting it preserves existing backend defaults. Optional PATCH `expectedProfileId` and
`expectedBackend` (`legacy` or `playaos`) reject account/backend mismatches with 409 before any
write. They are checked against server authentication/configuration, never used to select an actor.

GET also advertises `profileWriteVersion: 1` when these write guards are supported; new
mobile clients require this capability before saving/queueing migrated profile writes.
These metadata fields do not replace authentication.

Full profile including camp-year-specific fields (attendance, transport, tickets).
By default in PlayaOS mode, reads and writes use the organization's **active camp year**, selected by the
canonical API rather than the device/server calendar year. Member identity comes from the verified
Bearer token; body `id` and `role` cannot select another member. Optional PATCH `year` pins the captured annual write target. Legacy deployment
continues selecting its current calendar year.

Additional response fields: `firstName`, `lastName`, `playaName`, `homeCity`, `socialMedia`,
`showSocialsInDirectory`, `directoryNameDisplay`, `teamInterests`, `attendanceResponse`, `arrivalTime`,
`departureTime`, `departureTransportMode`, `burnerBusDepartureDate/Time`,
`burnerAirArrivalDate/Time`, `burnerAirDepartureDate/Time`, `privatePlaneArrivalDate/Time`, and
`privatePlaneDepartureDate/Time`. Missing values are `null`. Social media is an object with optional
`instagram`, `twitter`, `tiktok`, and `facebook` strings. Notification topic preferences and marketing
consent are fetched/updated through their separate endpoints below.

**Response:**
```json
{
  "id": "uuid",
  "name": "string",
  "email": "string",
  "phone": "string | null",
  "birthday": "YYYY-MM-DD | null",
  "bio": "string | null",
  "role": "string",
  "status": "string",
  "profilePhotoUrl": "string | null",
  "referralCode": "string",
  "isAttendingThisYear": "boolean",
  "createdAt": "ISO8601",
  "emergencyContact": "string | null",
  "emergencyContactName": "string | null",
  "emergencyContactRelationship": "string | null",
  "emergencyContactPhone": "string | null",
  "arrivalDate": "YYYY-MM-DD | null",
  "departureDate": "YYYY-MM-DD | null",
  "isBuildWeek": "boolean | null",
  "buildArrivalDate": "YYYY-MM-DD | null",
  "isStrike": "boolean | null",
  "transportMode": "driving | flying | burner_bus | rideshare | other | null",
  "burnerBusArrivalDate": "YYYY-MM-DD | null",
  "burnerBusArrivalTime": "string | null",
  "containerService": "string | null",
  "containerItemCount": "number | null",
  "containerShippingNotes": "string | null",
  "wantsBikeRental": "boolean | null",
  "bikeTypePreference": "ebike | pedal | null",
  "dietaryRestrictions": "string[]",
  "otherAllergies": "string | null",
  "hasEpipen": "boolean",
  "tshirtSize": "string | null",
  "cookOrCleanPreference": "cook | clean | no_preference | null",
  "yearJoined": "number | null",
  "yearsAttended": "number[]",
  "is747Alumni": "boolean",
  "adminTitle": "null (deprecated)",
  "adminRoles": "string[] | null",
  "shiftCapabilities": "string[] | null",
  "ticketStatus": "string | null",
  "ticketConfirmationNumber": "string | null",
  "ticketNotes": "string | null",
  "hasWillCallTicket": "boolean | null"
}
```

### PATCH /api/member/profile

Update profile fields. All fields optional; send only changed fields. Profile-level fields update the
acting member; camp-year fields update the active camp year in PlayaOS mode (current calendar year on
legacy). Explicit `null` clears nullable fields; explicit `false` and empty arrays are preserved.

`yearsAttended` optionally replaces personal attendance history: at most 150 unique integer years
from 1900 through the current UTC calendar year. Omission leaves history unchanged; `[]` clears it.
Deselected years are marked `not_attending`, preserving travel/ticket records and future planning rows.
PlayaOS saves profile, annual fields and history in one transaction; explicit annual attendance fields
win if both are supplied on either backend. The retained legacy host uses separate writes and may partially save on failure.
Legacy profile reads retain old null/undecided history entries but exclude `not_attending`; canonical
reads report confirmed attending past/present years only. Neither profile history includes future RSVP planning. Deploy the canonical API history contract before clients
send this field; the SDK 0.56 adapter forwards this additive field using a local type extension.

PATCH additionally accepts the response fields listed above, excluding protected profile metadata.
`firstName` is a nonempty string (max 200); `lastName` may be empty (max 200). Explicit first/last
fields take precedence over the legacy `name` split. `playaName` (max 50), `homeCity` (max 200), and
`socialMedia` are nullable; `showSocialsInDirectory` is boolean; `directoryNameDisplay` is
`name | playa_name | both`; `teamInterests` is a string array. `attendanceResponse` is
`attending | not_attending | undecided`. Arrival/departure windows are
`morning | afternoon | evening | null`; flight/bus times are `HH:MM[:SS] | null`; added dates are
`YYYY-MM-DD | null`. Both transport directions accept `personal_vehicle | rv | burner_air |
private_plane | burner_bus | rideshare | other | null` in PlayaOS mode. Ambiguous legacy
`driving`/`flying` values are rejected there rather than guessed. Ticket metadata is read-only on
this endpoint; migrate ticket changes through the ticket-specific contract.

**Request body** (all optional):
```json
{
  "name": "string (min 2 chars, legacy full-name input; stored as first/last name)",
  "phone": "string | null",
  "birthday": "YYYY-MM-DD | '' | null",
  "bio": "string | null",
  "emergencyContactName": "string | null",
  "emergencyContactRelationship": "string | null",
  "emergencyContactPhone": "string | null",
  "arrivalDate": "YYYY-MM-DD | null",
  "departureDate": "YYYY-MM-DD | null",
  "isBuildWeek": "boolean",
  "buildArrivalDate": "YYYY-MM-DD | null",
  "isStrike": "boolean",
  "transportMode": "driving | flying | burner_bus | rideshare | other | null",
  "burnerBusArrivalDate": "YYYY-MM-DD | null",
  "burnerBusArrivalTime": "string | null",
  "containerService": "string | null",
  "containerItemCount": "number | null",
  "containerShippingNotes": "string | null",
  "wantsBikeRental": "boolean",
  "bikeTypePreference": "ebike | pedal | null",
  "dietaryRestrictions": "string[]",
  "otherAllergies": "string | null",
  "hasEpipen": "boolean",
  "tshirtSize": "string | null",
  "cookOrCleanPreference": "cook | clean | no_preference | null"
}
```

**Response:** `{ "success": true }`

### POST /api/member/profile/photo

Upload profile photo. Send as `multipart/form-data` with a `photo` field. Accepts `image/jpeg`, `image/png`, `image/webp`.

### DELETE /api/member/profile/photo

Delete profile photo.

---

## Dashboard

### GET /api/member/dashboard

Aggregated dashboard summary for the authenticated member on both backends.
Canonical mode bridges ADR-108 `/members/me/mobile-dashboard`, requiring a configured active camp year.
It uses verified member identity and never falls back to legacy. Canonical auth/config/read rejections retain
upstream HTTP status; malformed upstream success returns 502. No SDK release or org key in the native bundle.

Optional query: `dateFrom=YYYY-MM-DD` (validated calendar date; defaults to the server UTC day).
The legacy server selects the current calendar year; canonical uses the configured org active year. The response adds `year`, `hasPaidBaseDues`,
annual `profile.isAttendingThisYear`, `playaName`, `homeCity`, `profilePhotoUrl`, and JSON
`failedSections` (`profile`, `payment`, `shelter`, `shifts`, `documents`, `dates`). Consumers must
check this metadata before treating a zero unsigned count, false dues status, or empty list as known.
A failed annual profile read marks `profile`; a failed identity read fails the request.

Unsigned count subtracts completed member signatures from active annual signable documents.
Both document-read failures mark `documents`. Dues or balance failures mark `payment`.
Payment/shelter can be null; payment amounts and `remaining` can be null (unknown), never inferred
as zero from missing values. Dates are visible only; shelter assignments are annual-scoped.
Native adoption validates JSON failure metadata and normalizes it to its local status Set; deployment order is canonical API, companion adapter, then native release.

**Response:**
```json
{
  "profile": {
    "id": "uuid",
    "name": "string",
    "email": "string",
    "role": "string",
    "status": "string"
  },
  "payment": {
    "status": "string",
    "amountOwed": "number",
    "amountPaid": "number",
    "remaining": "number"
  },
  "shelter": {
    "id": "uuid",
    "name": "string",
    "type": "string"
  },
  "upcomingShifts": [
    {
      "id": "uuid",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "type": "string"
    }
  ],
  "unsignedDocumentsCount": "number",
  "importantDates": [
    {
      "id": "uuid",
      "title": "string",
      "date": "YYYY-MM-DD",
      "description": "string | null",
      "category": "string"
    }
  ],
  "referralLink": "string (full URL)"
}
```

`payment` and `shelter` may be `null`.

---

## Devices (Push Notifications)

### GET /api/member/devices

List active device tokens for the authenticated user.

**Response:**
```json
{
  "devices": [
    {
      "id": "uuid",
      "token": "string",
      "platform": "ios | android",
      "environment": "sandbox | production",
      "isActive": true,
      "createdAt": "ISO8601",
      "updatedAt": "ISO8601"
    }
  ]
}
```

### POST /api/member/devices

Register a device token. Upserts on `(user_id, token)`.

**Request body:**
```json
{
  "token": "string (1-500 chars)",
  "platform": "ios | android",
  "environment": "sandbox | production (default: production)"
}
```

**Response (201):** `{ "id": "uuid", "registered": true }`

### DELETE /api/member/devices

Deactivate a device token (soft delete).

**Request body:**
```json
{
  "token": "string"
}
```

**Response:** `{ "unregistered": true }`

---

## Shifts

### GET /api/member/shifts

List shifts. Query params control the view.

**Query params:**

| Param | Values | Default |
|-------|--------|---------|
| `type` | `available`, `my-shifts` | `available` |
| `date` | `YYYY-MM-DD` (shifts on/after) | today |

**Response (type=available):**
```json
{
  "shifts": [
    {
      "id": "uuid",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "type": { "id": "uuid", "name": "string", "description": "string | null" },
      "currentSignups": "number",
      "maxSlots": "number",
      "isFull": "boolean",
      "isSignedUp": "boolean",
      "isEligible": "boolean"
    }
  ],
  "profile": {
    "arrivalDate": "YYYY-MM-DD | null",
    "departureDate": "YYYY-MM-DD | null",
    "status": "string"
  }
}
```

**Response (type=my-shifts):**
```json
{
  "shifts": [
    {
      "signupId": "uuid",
      "signupStatus": "string",
      "id": "uuid",
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "maxSlots": "number",
      "type": { "id": "uuid", "name": "string", "description": "string | null" }
    }
  ]
}
```

### Shift read migration notes

Mobile sends an explicit device-local `date` for both shift views rather than relying on the
server's default date. Under PlayaOS, reads use verified member domains; eligibility travel
comes from the organization's active year. Canonical IDs and signup state are returned unchanged.
Missing assigned-shift types are returned as `null` instead of failing the list. Nullable shift
times must not be replaced with guessed calendar times. The legacy adapter returns
500 if profile, annual-travel or signup lookup fails; a missing annual row is valid, but a failed
lookup never becomes unrestricted eligibility or an empty signup list. No legacy fallback occurs
when the canonical API rejects a request.

### POST /api/member/shifts

Sign up for a shift. Requires active status. Validates capacity and attendance date eligibility.

**Request body:**
```json
{
  "shiftId": "uuid"
}
```

**Response (201):** `{ "success": true }`

**Error codes:** 403 (not active), 404 (shift not found), 409 (full or already signed up), 400 (outside attendance dates).

### DELETE /api/member/shifts

Cancel a shift signup.

**Query params:** `signupId=uuid`

**Response:** `{ "success": true }`

---

## Events

### GET /api/member/events

List camp events for the current year.

### POST /api/member/events/rsvp

RSVP to an event. Body: `{ eventId: string }`.

### DELETE /api/member/events/rsvp/{id}

Cancel an RSVP.

### POST /api/member/events/task-signup

Sign up for an event task. Body: `{ taskId: string }`.

### DELETE /api/member/events/task-signup/{id}

Cancel a task signup.

---

## Documents

### GET /api/member/documents

List active documents for the current camp year and the member’s signature status for each.

**Response:**

```json
{
  "documents": [
    {
      "id": "uuid",
      "title": "string",
      "description": "string | null",
      "type": "agreement | reference",
      "status": "signed | pending",
      "filePath": "string | null",
      "externalUrl": "string | null",
      "url": "string | null",
      "htmlContent": "string | null",
      "signedAt": "ISO8601 | null",
      "dueDate": "YYYY-MM-DD | null",
      "isRequired": "boolean"
    }
  ],
  "unsignedCount": "number"
}
```

`filePath` is the storage object key when the document is a file; it may be `null` when the document is HTML-only or external-only. Use `htmlContent` for in-app HTML preview; use `externalUrl` when the source is an external link. The `url` field is a backward-compatible alias: `externalUrl || filePath` (prefer `externalUrl` / `filePath` for new clients).

### POST /api/member/documents/download-url

Returns a short-lived signed URL to download a file from the `documents` storage bucket.

**Body:** `{ "filePath": "string" }` — must match `file_path` of an **active** document for the **current year** (otherwise `404`). Note: As an authenticated endpoint, any active camp document's file is accessible to logged-in members.

**Response:** `{ "url": "string" }`

**Errors:** `400` (invalid body, JSON, or path traversal), `401` (missing/invalid auth), `404` (no matching document), `500` (storage or database error).

### POST /api/member/documents/sign

Sign a document with a drawn signature. Uploads the signature image to Supabase Storage and records the signature with audit data (IP, user-agent, legal name).

**Body:**

```json
{
  "documentId": "uuid",
  "signatureDataUrl": "data:image/png;base64,...",
  "legalName": "Full Legal Name"
}
```

**Validation:**

- `signatureDataUrl` must start with `data:image/png;base64,`
- The base64 payload is length-checked before decode and must stay within the encoded size equivalent of a 512KB PNG (about 683KB plus the prefix)
- The decoded PNG must be at most 512KB
- `legalName` must be non-empty (trimmed server-side)
- Duplicate signatures for the same document by the same user are rejected (409)

**Response:** `{ success: true }` (201)

**Error responses:**

- `400` Bad Request
  - Returned for invalid JSON, missing fields, invalid signature format, or signatures that exceed size limits
  - Example: `{ "error": "Invalid signature format" }`
- `401` Unauthorized
  - Returned when the bearer token is missing or invalid
  - Example: `{ "error": "Unauthorized" }`
- `404` Not Found
  - Returned when the target document does not exist
  - Example: `{ "error": "Document not found" }`
- `409` Conflict
  - Returned when the authenticated user has already signed the document
  - Example: `{ "error": "Already signed" }`
- `500` Internal Server Error
  - Returned for unexpected storage or database failures
  - Example: `{ "error": "Failed to sign document" }`

---

## Dues & Payments

### POST /api/member/dues

Record a dues payment. Body contains payment details from Givebutter.

### GET /api/member/payments

Payment history for the authenticated member.

---

## Directory

### GET /api/member/directory

Pagination defaults to `limit=50`, `offset=0`. Both must be unsigned decimal safe integers;
`limit` must be positive and is capped at 100. `offset` must leave room for the page range
(maximum `Number.MAX_SAFE_INTEGER - 100`). Empty, negative, fractional, malformed or unsafe
values return 400 before either backend is queried. Legacy pages order by name, then profile ID.
Filters are applied before pagination/counting. `q` searches real or playa names as literal,
case-insensitive substrings; it does not search email. `homeCity` is a literal case-insensitive city
substring (send plain text, not LIKE wildcards). `comingThisYear=true|false` selects attendance;
`filter=attending` remains an alias when the boolean parameter is omitted. Optional UUID filters:
`id` (exact directory profile, also used for safe detail), `shelterId`, and `shiftTypeId` (type, not
individual shift, in the selected backend's current year). Invalid filter values return 400.

Canonical reads require verified camp membership and use the organization active year; legacy reads
retain calendar-year behavior. Test accounts and non-directory roles are excluded. Missing,
ineligible or cross-camp detail IDs return an empty `members` page rather than private profiles.

Rows include `id`, abbreviated `name` (admins retain full names), `playaName`, `homeCity`,
`directoryNameDisplay`, `profilePhotoUrl`, `bio`, `yearJoined`, `yearsAttended`, `role`,
`isAttendingThisYear`, `is747Alumni`, `showSocialsInDirectory` and opted-in `socialMedia` (otherwise
null). Email, phone, emergency details and administrative fields are never returned. Canonical
photo URLs retain their origin; legacy photos use the legacy public storage origin. Authentication
or canonical failures never retry legacy data. Deploy PlayaOS ADR-106's directory mode before
this companion adapter, then release the mobile client.

Directory listing of profiles with `role` in `member` or `admin`, with name, photo, and `member_camp_years` details. There is no `status` filter in this API.

`yearsAttended` lists calendar years in which the member has `attendance_response` = `attending` on `member_camp_years` (not years marked not attending or undecided).

---

## Shelter

### GET /api/member/shelter

Get the authenticated member's shelter assignment and shelter details.

### POST /api/member/shelter

Create a new shelter.

### PATCH /api/member/shelter

Update shelter details (owner only).

### DELETE /api/member/shelter

Delete a shelter (owner only).

### POST /api/member/shelter/generate-name

AI-generated shelter name suggestion.

### POST /api/member/shelter/invite

Invite a member to your shelter. Body: `{ memberId: string }`.

### POST /api/member/shelter/join

Join a shelter. Body: `{ shelterId: string }`.

### POST /api/member/shelter/leave

Leave your current shelter.

### POST /api/member/shelter/respond

Respond to a shelter invite. Body: `{ inviteId: string, accept: boolean }`.

---

## Notifications & Preferences

### GET /api/member/notifications

List notifications for the authenticated member.

### PATCH /api/member/notifications

Mark notifications as read. Body: `{ notificationIds: string[] }`.

### GET /api/member/preferences

Returns communication preferences plus, for users who can access the admin portal, merged **`adminNotifications`**.

**Response shape:**

- `emailMarketingOptIn` — boolean
- `adminNotifications` — present only when the profile has admin portal access (`is_developer`, `admin` / `super_admin` role, or at least one recognized `admin_roles` value: `super_admin`, `finance`, `operations`, `membership`, or `scholarship`). Object with booleans (defaults applied for missing keys):
  - `applications`, `payments`, `shifts`, `logistics` — default `true` when unset
  - **`shiftCoverageAlerts`** — **default `false`** (opt-in for future shift coverage gap alerts)

### PATCH /api/member/preferences

Body must include **`emailMarketingOptIn`** (boolean).

Optional **`adminNotifications`**: partial object (`applications`, `payments`, `shifts`, `logistics`, **`shiftCoverageAlerts`**). At least one key required when provided. Updates are merged with existing stored prefs and defaults (omit a key to leave it unchanged). Only users with admin portal access may send `adminNotifications` (otherwise **403**).

---

## Packing List

### GET /api/member/packing

List packing items for the authenticated member.

### POST /api/member/packing

Create a packing item. Body: `{ name: string, category?: string }`.

### PATCH /api/member/packing/{id}

Update a packing item (e.g., mark packed). Body: `{ packed?: boolean, name?: string }`.

### DELETE /api/member/packing/{id}

Delete a packing item.

**Under `PLAYAOS_BACKEND=playaos`** (ADR-103 swap) these routes proxy PlayaOS v1 `/packing*`, and the bearer is the
PlayaOS member token (resolved with `GET /members/me`; 401 if PlayaOS rejects it). Response shapes are unchanged, with
these differences: item `id`s are opaque path-safe strings (not uuids) — pass them back verbatim; category `id`s are
category **names**, so `POST` takes `categoryId: <name>` and ignores `priority` (PlayaOS has none; `priority` is always
`null`); `PATCH` with `status: "review"` returns 400 (PlayaOS has no settable "no status"); `DELETE` accepts only the
member's own (`isCustom: true`) items and returns 400 otherwise.

---

## Rideshare

All rideshare routes return **404** under `PLAYAOS_BACKEND=playaos` (feature dropped, PLA-1198; ADR-103).

### GET /api/member/rideshare

List rideshare offers and requests.

### POST /api/member/rideshare/offer

Create a ride offer.

### DELETE /api/member/rideshare/offer/{id}

Delete a ride offer.

### POST /api/member/rideshare/request

Create a ride request.

### DELETE /api/member/rideshare/request/{id}

Delete a ride request.

### POST /api/member/rideshare/join

Join an existing ride. Body: `{ offerId: string }`.

---

## Playa Info

### GET /api/member/playa/art

Playa art installations from `bm_art` table (synced via Edge Function).

**Query params:** `q` (search name/artist/description), `page` (1-based, default 1), `pageSize` (1-100, default 60)

**Response:**

```json
{
  "art": [
    {
      "uid": "string",
      "name": "string | null",
      "artist": "string | null",
      "description": "string | null",
      "locationString": "string | null",
      "gpsLatitude": "number | null",
      "gpsLongitude": "number | null",
      "imageUrl": "string | null",
      "donationLink": "string | null",
      "url": "string | null"
    }
  ],
  "pagination": { "page": 1, "pageSize": 60, "totalCount": 0, "totalPages": 0 }
}
```

### GET /api/member/playa/events

Playa events from `bm_events` + `bm_occurrences` tables (synced via Edge Function).

**Query params:** `q` (search title/description/camp), `type` (event_type filter), `date` (YYYY-MM-DD), `page` (1-based, default 1), `pageSize` (1-100, default 50)

**Response:**

```json
{
  "events": [
    {
      "uid": "string",
      "title": "string | null",
      "description": "string | null",
      "eventType": "string | null",
      "eventTypeAbbr": "string | null",
      "hostedByCamp": "string | null",
      "locatedAtArt": "string | null",
      "url": "string | null",
      "allDay": false,
      "occurrences": [{ "startTime": "ISO8601", "endTime": "ISO8601", "date": "YYYY-MM-DD" }]
    }
  ],
  "eventTypes": ["string"],
  "pagination": { "page": 1, "pageSize": 50, "totalCount": 0, "totalPages": 0 }
}
```

### GET /api/member/gates

Playa gate status. Returns **404** under `PLAYAOS_BACKEND=playaos` (portal-only; ADR-103).

---

## Application

### GET /api/member/application

Get the authenticated user's application.

Response includes `profile.birthday` and, when an application exists, `application.birthday` as `YYYY-MM-DD | null`.

### POST /api/member/application

Create a new application. After validating the profile transition and saving the application, the server sets the authenticated user’s profile status to `pending` using its service client; member sessions cannot write this protected field directly. If an earlier attempt saved a `pending` application but left the profile `registered`, retrying completes only the profile transition and returns the saved application ID. The status update matches the validated prior status; a missing profile status or concurrent status change returns `409`.

`birthday` is optional for mobile compatibility. Omit it until the mobile application flow captures birthday; when present, send `YYYY-MM-DD`, `""`, or `null`.

### PATCH /api/member/application

Update an existing application.

`birthday` is optional. Omitted values leave any existing birthday unchanged; `""` or `null` clears it.

### PUT /api/member/application

Submit/finalize an application.

Alias for `PATCH`; same optional `birthday` behavior.

---

## Bikes

### GET /api/member/bikes

List available bikes and user's rental.

### GET /api/member/bikes/{id}

Get bike details.

---

## Booking (Public, No Auth)

Interview slot booking for applicants. No `Authorization` header required.

### GET /api/booking/{slug}/slots

Available interview time slots.

**Query params:** `date` (YYYY-MM-DD, optional).

### POST /api/booking/{slug}

Book an interview slot.

### POST /api/booking/{slug}/{bookingId}/cancel

Cancel a booking.

---

## Date Format Convention

All date fields use `YYYY-MM-DD` format: `birthday`, `arrivalDate`, `departureDate`, `buildArrivalDate`, `burnerBusArrivalDate`, shift `date`, event dates, etc.

Timestamps use ISO 8601 (`createdAt`, `updatedAt`).

---

## Internal Routes (Not for Mobile)

These routes are used by the admin web portal, cron jobs, webhooks, and internal services. They are not part of the mobile API contract.

### Admin (`/api/admin/*`) -- requires admin role
- `/api/admin/applications` -- application management (list, review)
- `/api/admin/applications/[id]` -- single application actions
- `/api/admin/bikes`, `/api/admin/bikes/[id]` -- bike fleet management
- `/api/admin/checkin`, `/api/admin/checkin/checkout` -- event check-in/checkout
- `/api/admin/contacts` -- Resend contact sync
- `/api/admin/documents/signed-pdf` -- admin document download
- `/api/admin/interviews/[bookingId]/ical` -- iCal download for interview
- `/api/admin/interviews/feed/[interviewerId]` -- interviewer calendar feed
- `/api/admin/interviews/feed/all` -- all interviews calendar feed
- `/api/admin/inventory`, `/api/admin/inventory/audit` -- inventory management
- `/api/admin/members`, `/api/admin/members/[id]` -- member CRUD; `GET` includes departure transport fields; `PATCH` actions: `update_role`, `update_status`, `edit_profile`, `update_admin_roles`, `set_bike_interest`
- `/api/admin/notifications` -- send admin notifications
- `/api/admin/tasks` -- admin task management

### Cron (`/api/cron/*`) -- triggered by Vercel Cron, validates CRON_SECRET
- `/api/cron/application-audit` -- audit stale applications
- `/api/cron/draft-cleanup` -- clean up draft records
- `/api/cron/kitchen-briefing` -- daily kitchen briefing email
- `/api/cron/reminders` -- scheduled reminder emails
- `/api/cron/stale-bookings` -- expire old bookings
- `/api/cron/token-expiry` -- expire old device tokens
- `/api/cron/webhook-alerts` -- alert on webhook failures

### Webhooks (`/api/webhooks/*`) -- signature-validated, no Zod
- `/api/webhooks/givebutter` -- payment events
- `/api/webhooks/resend` -- email delivery events
- `/api/webhooks/ses` -- SES bounce/complaint tracking

### Other Internal
- `/api/auth/google/callback` -- Google OAuth callback
- `/api/auth/google/disconnect` -- unlink Google account
- `/api/queue/resend` -- SQS-triggered email queue processor
- `/api/sanity/preview`, `/api/sanity/disable-draft` -- Sanity CMS preview mode
- `/api/sanity/revalidate` -- **POST** Sanity webhook (signed with `SANITY_WEBHOOK_SECRET` via `next-sanity/webhook` `parseBody`). On success, calls `revalidatePath` for marketing routes: `/about`, `/events`, `/gallery`, `/join`. Returns `{ revalidated: true, paths: [...] }` or `401` / `501` / `500`.

---

## `/api/mcp` — ChatGPT App (MCP server)

Streamable HTTP MCP server exposing the member packing list and pack organizer.
Returns **404** under `PLAYAOS_BACKEND=playaos` (as does `/.well-known/oauth-protected-resource`); the hosted
PlayaOS MCP server replaces it (ADR-103).

- **Method:** `POST` (and `GET` for SDK handshake). JSON-RPC 2.0.
- **Auth:** `Authorization: Bearer <Supabase access token>` for all `oauth2` tools.
  Tokens issued via Supabase OAuth (Dynamic Client Registration enabled at
  `/auth/v1/oauth/clients/register` per RFC 7591). One tool
  (`search_packing_list`) is unauthenticated.
- **Year scope:** Server-derived (`new Date().getFullYear()`). Members never pass year.
- **Tools:** `search_packing_list` (noauth), `get_my_packing_list`, `add_packing_item`,
  `update_item_status`, `list_my_bins`, `create_bin`, `assign_item_to_bin`,
  `bulk_assign_items_to_bins`, `delete_bin`, `rename_bin`, `merge_bins`,
  `what_am_i_missing`.
- **Error codes:** `-32001` Unauthorized · `-32602` Invalid params · `-32603` Internal.

Source: `src/app/api/mcp/route.ts`; tools under `src/lib/mcp/tools/`.
- `/api/unsubscribe` -- email unsubscribe handler

## Member inbox

`GET /api/member/inbox?limit=100&offset=0` requires a member Bearer token. Limit is 1–100; offset is nonnegative. Returns `notifications`, `total`, `unreadCount` and `receiptContext: { profileId, backend, writeVersion: 1 }`. Messages contain only id, category, title, body, createdAt, sentAt, readAt and optional `data.link`. Legacy reads paginate within the existing latest-100 window; its total describes that window, while unreadCount describes the full inbox.

`PUT /api/member/inbox` requires `{ notificationIds, expectedProfileId, expectedBackend }`, with 1–100 UUIDs and expectations captured from receiptContext. Account/backend transitions return 409 before writing. Every ID must belong to the authenticated inbox; invalid batches fail atomically. Repeated receipts are idempotent. Neither operation acknowledges later arrivals or advances a whole-inbox seen timestamp. Authentication, lookup and upstream failures propagate without legacy fallback.

Deploy canonical ADR-107 schema/API first, then this companion adapter, then the mobile consumer. Native OAuth activation and device verification remain separate. See [decision 011](../../context/decisions/011-mobile-inbox.md).

## Member camp dates

`GET /api/member/important-dates` requires a member Bearer token and returns `{ year, dates }`. Each visible date contains `id`, `title`, `description`, `date`, `endDate` and `category`. Rows are ordered by date. Canonical mode chooses the organization's active camp year; legacy mode retains the server calendar year. Caller year parameters do not change the target. Authentication and read failures propagate without legacy fallback. Deploy this endpoint before the mobile consumer. See [decision 012](../../context/decisions/012-mobile-camp-dates.md).

## Off-season mobile API maintenance

When `MOBILE_MAINTENANCE_MODE=true`, `/api/member` and `/api/admin` requests carrying Authorization respond with HTTP 503,
`Cache-Control: no-store`, `Retry-After: 3600`, and JSON `{error, code: "MOBILE_MAINTENANCE"}`.
Cookie-based browser adapters continue through their existing authentication and origin checks;
unauthenticated requests still reach route-owned denial. No domain mutation runs while gated. When disabled, original route
authentication and contracts remain. This gate does not cover direct Supabase writes or public
booking endpoints; a compatible maintenance OTA and installed-client verification are required.

### Remaining mobile parity reads (WAF-380)

- `GET /api/member/pay-dues` is bearer-only and derives the member/year on the server. Legacy response:
  `{ backend: "legacy", year, hasPaidBaseDues, selectedDuesTier, transportMode, widgets, scholarship }`.
  Widget entries retain `id, category, tier_key, widget_id, label, is_active, year`; scholarship is nullable
  `{ promoCode, discountAmount }`. Failed reads fail the request rather than fabricating balances or benefits.
  Canonical mode authenticates first, then returns `410` with `code: "LEGACY_MOBILE_HOST_REQUIRED"` so the
  native client can offer the camp website. Other failures must remain retryable errors.
- `GET /api/member/directory/options` returns `{ year, myShelterId, shiftTypes: [{ id, name }] }` for the authenticated
  member in both backends. `year` is server-owned: calendar year on legacy, configured active year on canonical. No member/year override is
  accepted. Canonical reads use the self-only `/api/v1/members/me/directory-options` aggregate; deploy that
  companion route before activating this canonical read.
- Packing GET adds `writeContext: { profileId, backend: "legacy" | "playaos", year, writeVersion: 1 }`.
  New POST, PATCH and DELETE clients must echo the complete context in their JSON body. Wrong profile,
  backend or current year returns `409` without applying the edit; malformed/unsupported context returns
  `400`. Older payloads without context remain supported. The native client separately binds host and auth
  subject; profile IDs must never be guessed from canonical auth subjects. Canonical IDs remain opaque
  base64url encodings of slugs, and categories are names, not legacy UUIDs. Status writes pass the captured
  year explicitly to the canonical API; canonical personal items remain account-global. Legacy custom-item
  guarded updates/deletes also filter the captured year. Keep rejected offline edits for manual recovery.
- `POST /api/member/dues` accepts optional `expectedUserId`. New native clients bind tier selections to
  the initiating legacy account; a mismatch returns `409` before reads/writes. Old `{ tier }` payloads remain
  supported. Canonical tier selection retains the existing authenticated website handoff.
