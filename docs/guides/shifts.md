# Shifts developer guide

Shifts are scheduled labor slots for a camp year. Admins create and assign them in
the portal; members browse visible shifts, sign themselves up, and see coworkers on
`/member/shifts`.

Use this guide when changing shift creation, signup, notification, or API behavior.

## Source map

| Concern | Source |
|---------|--------|
| Admin portal actions | `apps/portal/src/app/admin/shifts/shift-crud-actions.ts`, `shift-batch-actions.ts`, `shift-assignment-actions.ts` |
| Member portal page/actions | `apps/portal/src/app/member/shifts/page.tsx`, `actions.ts`, `available-shifts.tsx` |
| Member portal API route | `apps/portal/src/app/api/member/shifts/route.ts` |
| Embed member shift API | `services/api/src/routes/embed/shifts.ts`, `packages/portal-data/src/shifts/signup.ts` |
| Shared DB queries and v1 API helpers | `packages/db/src/queries/shifts.ts` |
| v1 API route definitions | `services/api/src/routes/v1/shifts.ts` |
| Cache invalidation paths | `packages/portal-infra/src/cache/invalidate.ts` |
| Schema | `packages/db/src/schema/schema.ts` (`shifts`, `shift_types`, `shift_signups`) |

## Data model

- `shift_types` are org-scoped work categories.
- `shifts` belong to an org, a shift type, and a numeric `year`.
  - Portal admin actions derive `year` from `shiftDate.slice(0, 4)`.
  - v1 API create/update accepts `year` explicitly.
- `isPublished` defaults to `true`. There is no separate publish step for normal
  portal-created shifts.
- `maxSlots` is capacity. Portal admin forms require a positive capacity, while
  v1 API and direct database writes may use `null`. Portal member signups treat an
  existing `null` value as unlimited; the embed signup helper instead treats it as
  the default capacity of `6`.
- `shift_signups` link a member profile to a shift.
  - `status` is constrained to `signed_up`, `confirmed`, `completed`, or `no_show`.
  - Portal admin assignments use `confirmed`; `forceAssigned` is true only when
    the admin uses the force option. The v1 assign helper always marks admin
    assignments as force-assigned.
  - Member self-signups use `signed_up`.
  - A unique constraint prevents the same member from signing up twice for one shift.

## Admin workflow

Admins manage shifts at `/admin/shifts`.

### Create and bulk-create

Single shift creation validates:

- `shift_date` is `YYYY-MM-DD`
- `start_time` / `end_time` are `HH:MM`
- `end_time` is after `start_time`
- `max_slots` is at least `1`
- the selected shift type belongs to the same org

Bulk creation creates one shift per selected `date x time window`. The server caps
the request at 500 shifts and rejects duplicate time windows with the same start and
end time.

```text
3 selected dates x 2 time windows = 6 shifts
```

Bulk date choices come from the camp event dates configured in settings. If those
dates are missing, the dialog has no dates to offer.

### Visibility and notification

Shifts are visible to members as soon as they are created because `isPublished`
defaults to `true`. The historical publish/unpublish v1 endpoints still exist for
explicit API control and backwards compatibility, but the portal UI no longer has a
"publish" step.

The **Notify Members** action does not make shifts visible. It sends one push
notification batch to members who already have `confirmed` shift assignments in the
active camp year:

- source: `notifyAssignedMembers()`
- filter: `shifts.year = activeYear.year`
- filter: `shift_signups.status = "confirmed"`
- notification category: `shift_assignment_notification`

Self-signups with status `signed_up` are not included in that notification batch.

## Member workflow

Members use `/member/shifts` to browse available shifts, sign up, cancel their own
signup, and review upcoming/past assignments.

### Gate and active-year rules

The page requires a member profile. If the profile is missing, the user is redirected
to `/apply`.

Before showing shifts, the page checks the shift gate with the member's active-year
arrival and departure dates. Missing travel dates lock the page behind the
`GateLockScreen` prompt.

Available shifts are loaded only when:

- the member profile status is `active`
- the org has an active camp year
- the shift belongs to that active year
- the shift is published
- the shift date is today or later in `America/Los_Angeles`

### Signup checks

Both the server action (`signUpForShift`) and internal member API route
(`POST /api/member/shifts`) enforce the same signup constraints, though their
validation order can produce different error precedence for edge cases:

1. The org has an active camp year.
2. The caller has a profile in the org.
3. The caller's profile status is `active`.
4. The target shift belongs to the active year and is published.
5. The shift date is not in the past, using the `America/Los_Angeles` date.
6. The caller is not already signed up for the shift.
7. The shift date is within the caller's arrival/departure window, when those dates
   are set. For an event whose effective `ShelterManagement` feature is on, both dates
   are required. `GET /api/member/shifts` reports `isEligible: false` in that case, so
   the list does not offer a signup that POST refuses. Annual dates stay optional.
8. Capacity is available unless `maxSlots` is `null`. Capacity checks and inserts
   are serialized per shift to prevent concurrent overbooking.

Example internal API calls:

```bash
# Available shifts for the active year, on or after the date.
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://camp.playaos.app/api/member/shifts?type=available&date=YYYY-MM-DD"

# The caller's own upcoming shift signups.
curl -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://camp.playaos.app/api/member/shifts?type=my-shifts"

# Sign up for a shift.
curl -X POST \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"shiftId":"00000000-0000-0000-0000-000000000000"}' \
  "https://camp.playaos.app/api/member/shifts"

# Cancel the caller's own signup.
curl -X DELETE \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://camp.playaos.app/api/member/shifts?signupId=00000000-0000-0000-0000-000000000000"
```

The member API reads the request's event: pass `?eventId=` (portal middleware
forwards it, Bearer requests included). Without it, the route uses the
configured camp year's single event, or that year's annual shifts. A year with
several published events returns 409 `EVENT_REQUIRED` with the candidates, and an
unknown event returns 404.

The member API is a portal-internal route. Public API-key integrations should use
the v1 API in `services/api`.

## Embed member API

The embed API exposes member-self shift signup and cancel routes for embedded
clients:

| Operation | Auth | Notes |
|-----------|------|-------|
| `POST /api/embed/v1/shifts/signup` | Camp key + member bearer token | Body: `{ "shiftId": "...", "role": "volunteer" }`; returns `{ signupId, waitlisted }`. |
| `DELETE /api/embed/v1/shifts/signups/{signupId}` | Camp key + member bearer token | Cancels the caller's signup; returns `{ canceled, promotedSignupId }`. |

Both routes require an `active` membership. Embed auth admits any profile that is
not inactive or rejected, so the routes check the status themselves: a pending,
registered or other non-active member gets `403` with
`{ "error": "Only active members can sign up for or cancel shifts", "code": "FORBIDDEN" }`,
and nothing is written (playa-0i3qp.11.71).

This surface uses `packages/portal-data/src/shifts/signup.ts`, not the portal
member action. Its capacity behavior is different:

- If a shift is at capacity, signup succeeds as waitlisted (`waitlistedAt` is set)
  instead of returning "full".
- If `maxSlots` is `null`, this helper uses a capacity of `6` rather than treating
  the shift as unlimited.
- Canceling a signup promotes the earliest waitlisted signup by clearing
  `waitlistedAt`.
- It rejects unpublished shifts and shifts that have already started.

The typed API client exposes these as:

```typescript
await client.members.shifts.signup(
  { shiftId: "00000000-0000-0000-0000-000000000000", role: "volunteer" },
  { accessToken },
);

await client.members.shifts.cancel("00000000-0000-0000-0000-000000000000", { accessToken });
```

## Public v1 API

The API-key authenticated v1 shifts router lives in `services/api/src/routes/v1/shifts.ts`.

| Operation | Scope | Notes |
|-----------|-------|-------|
| `GET /shifts` | `shifts:read` | Supports `year`, `fromDate`, `toDate`, `publishedOnly`, `openOnly`, pagination. |
| `POST /shifts` | `shifts:write` | Admin-only create. `maxSlots: null` means unlimited. |
| `PATCH /shifts/{id}` | `shifts:write` | Updates mutable fields, including `isPublished`. |
| `POST /shifts/{id}/publish` | `shifts:write` | Explicitly sets `isPublished = true`. |
| `POST /shifts/{id}/unpublish` | `shifts:write` | Explicitly sets `isPublished = false`. |
| `DELETE /shifts/{id}` | `shifts:write` | Deletes the shift; DB cascade removes signups. |
| `POST /shifts/{id}/assign` | `shifts:write` | Admin assignment; validates the member profile belongs to the same org. |
| `GET /shifts/{id}/roster` | `shifts:write` | Returns capacity, filled count, slots remaining, and signups. |

`publishedOnly` and `openOnly` are parsed as explicit `"true"` / `"false"` strings in
the route implementation to avoid the common `z.coerce.boolean()` bug where
`?publishedOnly=false` would coerce to `true`.

## Cache invalidation

Use `invalidate.*` helpers instead of calling `revalidatePath()` directly.

| Change | Helper |
|--------|--------|
| Admin shift create/update/delete/copy/clear | `invalidate.adminShifts()` |
| Member self-signup or cancellation | `invalidate.memberShifts()` |
| Service setting changes that affect shifts | `invalidate.settingsServices()` |

## Pitfalls

- **Do not use the server clock year for shift records.** Portal shift writes derive
  `year` from the shift date; active-year reads call `getActiveYear(orgId)`.
- **Use the org in every query and join.** Shift, signup, profile, and shift-type
  joins must all be org-scoped.
- **Published no longer means "notified."** Published controls visibility; Notify
  Members only sends push notifications for confirmed assignments.
- **`maxSlots: null` is meaningful.** Portal and v1 paths treat it as unlimited
  capacity. The embed signup helper currently treats it as default capacity `6`, so
  check the call path before changing capacity behavior.
- **Member signup capacity is checked under a shift-row lock.** The portal member
  action and shared embed helper serialize capacity checks with their inserts. The
  internal member API route should preserve the same locking behavior when changing
  its signup implementation.
- **Past-shift checks use the Los Angeles date.** Match the existing
  `toLocaleDateString("sv-SE", { timeZone: "America/Los_Angeles" })` pattern when
  changing member signup or availability logic.
