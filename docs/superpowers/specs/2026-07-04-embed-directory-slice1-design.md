# Embed `<playaos-directory>` Slice 1 — member directory (auth-gated list) design

**Date:** 2026-07-04
**Issue:** [PLA-804](https://linear.app/feelingmindful/issue/PLA-804) (Slice 1 of the 8pt member-directory component)
**Status:** Approved — ready for implementation plan.
**Related:** PLA-806 (embed auth, done), PLA-820 (embed dues Slice 2 — same auth/endpoint pattern, done), PLA-803/807, ADR-040.

## Problem

The embed SDK registers a `<playaos-directory>` custom element, but its body is a **placeholder stub** ("Directory widget for {org}"). PLA-804 makes it a real member directory. This is Slice 1 of an 8pt component — the smallest shippable piece.

Two hard constraints from the codebase:
- **Member-gated, not public.** The portal directory itself gates access (paid base dues ∨ admin) and profiles carry PII, and there is **no per-profile "hide from directory" opt-out flag** (only `showSocialsInDirectory` + `directoryNameDisplay`). An unauthenticated public directory would leak members, so the embed directory requires member popup-auth.
- **No members-list embed endpoint exists** (`embed/members.ts` is `PUT /self` only). One must be added, mirroring the member-authed `GET /api/embed/v1/dues/me` (PLA-820).

## Current state (what exists — reuse)

| Piece | Location | Notes |
|---|---|---|
| `<playaos-directory>` stub | `packages/embed-sdk/src/index.ts` (~:218) | renders a placeholder; disabled message when `features.directory` off. **Replace its body.** |
| member-authed endpoint pattern | `services/api/src/routes/embed/dues.ts` | `authenticateEmbedSubmissionRequest` (ES256 popup token + `X-Camp-Key`, `profileId` from token) → query → Zod-validated JSON |
| popup-auth client | `packages/embed-sdk/src/auth.ts` (`ensureFreshToken`), `dues-status.ts` (helper pattern) | reuse |
| profiles list query | `listProfiles(orgId, filters)` `packages/db/src/queries/profiles.ts:73` | returns **full PII rows** — not directly usable; base for a safe projection |
| name shortening | `getDirectoryDisplayName(name, playaName, preference)` (portal `member/directory/page.tsx:13`) | "First L." default; `playa_name`/`both` variants — replicate as a shared pure helper |
| public storage URL | `getPublicUrl(bucket, path)` `@playa-os/portal-infra/storage/client:43` (services/api already imports portal-infra) | resolve `profilePhotoPath` without signing; the profile-photos bucket is public (portal photo route uses `getPublicUrl`) |
| directory feature flag | `config.features.directory` `embed/config.ts:89` | already delivered to the SDK |
| element base + test harness | `playaos-element.ts` (shadow DOM, `createElement`), `__tests__/index.test.ts` | jsdom, `el.render(config)` + `el.shadowRoot` assertions |
| `DirectoryProfileCard` | `packages/ui/src/directory-profile-card.tsx` | **React** — visual reference only; re-implement markup in vanilla `createElement` |

## Goals / Non-goals

**Goals (Slice 1):** a member-authed directory list endpoint (safe projection) + `getDirectory` helper + a real `<playaos-directory>` that gates on sign-in and renders basic member cards.

**Non-goals (→ follow-up slice issues):** search + "attending this year" filter (Slice 2) · member detail view + bio/arrival/departure/history (Slice 3) · socials (`showSocialsInDirectory`, Slice 3) · pagination (Slice 4) · real profile-photo signing (Slice 5) · public/unauthed directory (Slice 6 — needs a new per-profile opt-in flag, schema work).

## Architecture / data flow

```
<playaos-directory> render(config):
  !config.features.directory → disabled message (already stubbed)
  else → "Sign in to view the directory" button
    click → getDirectory(campKey):
       ensureFreshToken(campKey) → popup if needed → ES256 embed JWT
       → GET /api/embed/v1/directory   (Authorization: Bearer <jwt>, X-Camp-Key)
            authenticateEmbedSubmissionRequest → {orgId, profileId}  (401 if profileId null)
            → listDirectoryProfiles(orgId) → safe projection rows
            → map → DirectoryMember[] (displayName, photoUrl, homeCity, role, adminTitle, is747)
    → render N vanilla cards (createElement) in shadow DOM; replace the button
    (error/cancel → re-enable button + small message)
```

## Component 1 — safe query + shortening helper (`packages/db/src/queries/profiles.ts`)

- `directoryDisplayName(name, playaName, preference)` — **pure**, replicating the portal's `getDirectoryDisplayName` exactly ("First L." default; `playa_name` → playaName‖short; `both` → `Short "PlayaName"`). Exported + unit-tested.
- `listDirectoryProfiles(orgId)` — a **projection SELECT of only safe columns** (defense-in-depth: PII columns are never selected), filtered `role ∈ {member, admin, super_admin}` AND `isTestAccount = false`, ordered by `name asc`. Selects: `id, name, playaName, directoryNameDisplay, profilePhotoPath, homeCity, role, adminTitle`, and the `is747Alumni` custom field. **No `email`/phone/other PII.** Returns typed rows.

## Component 2 — `GET /api/embed/v1/directory` (`services/api/src/routes/embed/directory.ts`)

Mirrors `dues.ts`, registered in `services/api/src/index.ts`.
- Auth: `authenticateEmbedSubmissionRequest` (ES256 popup token + `X-Camp-Key`). `auth.error` → `auth.status`; `profileId` null → 401.
- `const rows = await listDirectoryProfiles(auth.orgId)`.
- Map each row → `{ displayName: directoryDisplayName(name, playaName, directoryNameDisplay), photoUrl: profilePhotoPath, homeCity, role, adminTitle, is747 }`. **`profilePhotoPath` already stores a full public URL** (the portal photo route persists `getPublicUrl(...)` into it; the portal `<Avatar>` consumes it directly) — pass it through, do **not** re-wrap with `getPublicUrl`. The response contains **no PII** (no email/phone/etc.). Missing photo → `null` (the element renders an initials avatar).
- Zod-validated response: `z.array(z.object({ displayName: z.string(), photoUrl: z.string().nullable(), homeCity: z.string().nullable(), role: z.string(), adminTitle: z.string().nullable(), is747: z.boolean() }))`.

## Component 3 — `getDirectory(campKey)` (`packages/embed-sdk/src/directory.ts`)

Mirrors `dues-status.ts`:
```
export interface DirectoryMember { displayName: string; photoUrl: string | null; homeCity: string | null; role: string; adminTitle: string | null; is747: boolean; }
export class EmbedDirectoryError extends Error { constructor(public readonly status: number) { … } }
export async function getDirectory(campKey: string): Promise<DirectoryMember[]> {
  const token = await ensureFreshToken(campKey);
  const res = await fetch(`${EMBED_API_BASE}/directory`, { headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey } });
  if (!res.ok) throw new EmbedDirectoryError(res.status);
  return res.json();
}
```
`EMBED_API_BASE` is the shared const now exported from `config.ts` (added in PLA-820).

## Component 4 — `<playaos-directory>` element (`packages/embed-sdk/src/index.ts`)

Replace the stub body of `PlayaosDirectoryElement.render(config)`:
- `!config.features.directory` → the existing disabled message (unchanged).
- else → a "Sign in to view the directory" button (`data-testid="directory-signin"`) + a results container (`data-testid="directory-list"`, `aria-live="polite"`).
- Button click: guard empty campKey; disable + "Loading…"; `await getDirectory(campKey)`:
  - success → clear the button, build one card per member with `createElement`: an avatar (`<img src=photoUrl>` when `photoUrl`, else an **initials placeholder** = first char of `displayName`), `displayName`, `homeCity`, `adminTitle`‖`role`, a "747" badge when `is747`; append to `directory-list`. Empty list → "No members to show."
  - error → re-enable button + "Couldn't load the directory — please try again."
- Vanilla `createElement`/`appendChild` only (no `innerHTML`); mirror `PlayaosDuesElement`'s style. `DirectoryProfileCard` React markup is a visual reference.

## Privacy / security

- Member-gated: the endpoint requires the ES256 popup token; org + viewer come from the verified token. No profile is returned to an unauthenticated caller.
- Safe projection only: `listDirectoryProfiles` selects **no PII** (no email/phone/contact) — only display-safe fields. `photoUrl` is a public storage URL or `null`. Response contains only display-safe fields.
- `isTestAccount = true` excluded; roles restricted to member/admin/super_admin.
- Socials, bio, contact, and any per-field PII are **out of scope** for Slice 1 (Slice 3 adds socials, gated by `showSocialsInDirectory`).

## Testing

- **Pure** (`profiles` query test): `directoryDisplayName` — the three preference branches + single-word + empty name.
- **Endpoint** (`embed/__tests__/directory.test.ts`, mock `authenticateEmbedSubmissionRequest` + `listDirectoryProfiles` + `getPublicUrl`): returns mapped members; 401 on auth fail / null profileId; **asserts no PII (email/phone/etc.) appears in the JSON**; `photoUrl` is `null` when `profilePhotoPath` is null (element renders initials).
- **Helper** (`directory.test.ts`): fetch with Bearer + X-Camp-Key; throws `EmbedDirectoryError` on non-ok.
- **Element** (`__tests__/index.test.ts`): feature-off → disabled; sign-in click → N cards render (mock `getDirectory`); error → button re-enabled.
- `pnpm --filter @playa-os/api run build` + `@playaos/embed-sdk` build clean.

## Acceptance criteria

- [ ] `listDirectoryProfiles(orgId)` — safe projection (**no PII**, no email), `role ∈ {member,admin,super_admin}`, `isTestAccount=false`, name-ordered; `directoryDisplayName` pure helper (exact portal parity). Unit-tested.
- [ ] `GET /api/embed/v1/directory` — `authenticateEmbedSubmissionRequest` (401 on null profileId), returns Zod-validated `DirectoryMember[]`, **no PII in the response**, `photoUrl` = public storage URL or `null`. Registered in `index.ts`.
- [ ] `getDirectory(campKey)` embed-sdk helper (Bearer + X-Camp-Key; `EmbedDirectoryError`).
- [ ] `<playaos-directory>` renders the disabled message when off, else a sign-in gate → member cards (photo, name, homeCity, role/adminTitle, 747 badge); error re-enables the button.
- [ ] Tests (pure/endpoint/helper/element incl. no-PII assertion) pass; api + embed-sdk builds clean.
