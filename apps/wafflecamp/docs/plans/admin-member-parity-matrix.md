# Admin ↔ member operational parity matrix

Tracks whether an admin can perform (on behalf of a member) every **operational** mutation a member can do for themselves.

Legend: **Done** · **PR1–PR4** · **Skip** (intentional) · **Out of scope**

| Domain | Member can | Admin surface | Status |
|--------|------------|---------------|--------|
| Shelter assign / join | Invite accept, request join | `/admin/shelters` Add member → confirmed; `/admin/members/[id]` Assign | **Done (PR1)** |
| Shelter move | Leave + join elsewhere | Move on shelters roster + member shelter panel | **Done (PR1)** |
| Shelter leave / remove | Leave shelter | Remove assignment (roster + member panel) | **Done (PR1)** |
| Confirm pending / invited | Accept invite | Confirm on roster (`adminSetAssignmentStatus` / approve) | **Done (PR1)** |
| Transfer ownership | Owner invite flow | Make owner on roster | **Done (PR1)** |
| Create shelter | Member create shelter | `adminCreateShelterForMember` (API/action; UI via shelters flows) | **Done (PR1)** |
| Edit shelter config | Member `updateShelter` | Inline editor on `/admin/shelters` + RV fee sync | **Done (PR1)** |
| Placement map | — (admin-only) | Placement map | **Done** (pre-existing) |
| Profile + camp-year travel | Profile form + `buildCampYearPayload` | Admin member detail `updateProfileFull` (shared helpers) | **Done (PR2)** |
| Profile photo | Member upload | Admin upload/replace on member detail | **Done (PR2)** |
| Attendance response | Profile / dedicated control | Admin attendance control on member detail | **Done** (pre-existing) |
| Tickets | Member tickets | `/admin/tickets` | **Done** (pre-existing) |
| Shifts / RSVP shifts | Mobile API / portal | `/admin/shifts` (+ member detail deep-link) | **Done (PR3)** |
| Bike interest | Portal survey + profile | Admin set interest on member detail; `/admin/bikes` | **Done (PR3)** |
| Bike rentals checkout | DustJunkie / portal | `/admin/bikes` inventory actions | **Done** (pre-existing) |
| Summer camp RSVP | Member summer camp | Admin upsert/cancel on behalf (`adminSubmitSummerCampRsvp` / cancel) | **Done (PR3)** |
| Meeting RSVP | Member meetings | Admin RSVP/cancel on behalf | **Done (PR3)** |
| Rideshare offers/requests | Portal + API | Support-only; not exposed on member detail | **Skip** (lower priority) |
| Packing / checklist / pack organizer | Portal personal state | — | **Skip** (unless ops requests) |
| Dues tier selection | Member pay dues | Fee assignment admin | **Done** (pre-existing) |
| Application draft | Applicant API | Applications admin | **Out of scope** for member ops |
| Sign documents as member | Member signing | — | **Out of scope** (legal) |
| Change password / email | Auth self-service | Auth admin invite/reset only | **Out of scope** |
| Device push tokens | Member device | — | **Out of scope** (security) |

## Auth convention (shelter + member admin writes)

- `requireAdminProfile` (or equivalent admin caller) + `createServiceClient()` — not user-scoped RLS.
- Admin assign/move → `status: "confirmed"` immediately (no invite email).
- Ownership transfer is an explicit action.

## Camp-year drift guard

Admin `updateProfileFull` must call shared `buildCampYearPayload` / `buildProfileUpdatePayload` so departure transport and future form fields cannot drift from the member path. See unit test under `admin/members`.
