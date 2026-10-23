# PLA-1189 — domain swap onto the PlayaOS facade

Tracks the domain-by-domain move from direct Supabase access to
`getPlayaos(memberToken)` / `@playaos/api-client` (ADR-085/086/095). The facade
itself landed in PLA-1188; this file lists what remains and the `/api/v1`
coverage blockers.

Counts are approximate call-site totals (files, `!*.test.*`), measured
2026-09-25.

## Status

| Domain | Primary surface | Call sites | v1 coverage | Status |
|---|---|---|---|---|
| auth/session | `auth.getUser/getSession`, profiles read | 68 files | ✅ `GET /members/me` | **In progress** — portal layout swapped |
| members / profiles / camp years | `profiles` (210), `member_camp_years` (66) | — | ⚠️ partial | Blocked for layouts: see below |
| applications | `applications` (76) | — | ✅ | Not started |
| dues / payments | `payments` (31) | — | ✅ | Not started |
| shelters | `shelters` (55) | — | ✅ | Not started |
| shifts | `shifts` (17) | — | ✅ `GET /shifts/admin`, `/shifts/types`, `/important-dates`, `/tags/assignments` | **Read cutover in this PR** — all writes remain on Supabase |
| bikes / DustJunkie | — | — | ✅ | Not started |
| packing | — | — | ❌ `/api/public` only | Blocked |
| documents | `documents` (29) | — | ✅ | Not started |
| reports / export | — | — | ✅ | Not started |
| ticket and vehicle-pass tracking | `/admin/tickets` | ✅ `GET /tickets/admin` | **Read cutover done** — ticket/pass mutations still use Supabase |
| cross-cutting | storage (9 files), realtime (8), rpc (13) | — | ⚠️ | See notes |

## Known `/api/v1` coverage blockers

- **`GET /members/me` is too thin for the admin and member layouts.** Those read
  `admin_roles`, `is_developer`, and `profile_photo_path`; the v1 `Member`
  presenter does not currently expose them. The `session` domain returns
  `{ id, email, name, role }` only, which is why the portal layout (which needs
  exactly that) is the first swap and the two role layouts are not.
- **Camp-scoped packing** exists only under `/api/public`, not `/api/v1`.
- **Shift administration writes** (shift types, shifts, signups, role/assignment edits, publish, clear/copy) still use the Waffles Supabase client. Read cutover alone does not clear the Supabase shutdown gate; port writes to the PlayaOS API before retiring that database.
- **Realtime / storage / RPC** have no v1 equivalent counted here; each needs a
  decision (endpoint, or drop) before it can move.

## Adopted pattern (per domain)

1. Add a `src/lib/playaos/domains/<domain>.ts` module with `legacy` and
   `playaos` implementations behind `resolveBackend("<domain>")`.
2. Swap the call site; keep action signatures and `Result<T>`.
3. Test both backends with `@playaos/api-client` mocked at the boundary.
4. Page trees under `src/app/(portal)/**` are not rewritten.
