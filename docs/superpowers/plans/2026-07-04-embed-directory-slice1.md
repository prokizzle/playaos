# Embed `<playaos-directory>` Slice 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `npx skills use Finesssee/linear-cli@subagent-driven-development` (recommended) or `npx skills use Finesssee/linear-cli@executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** A member-auth-gated `<playaos-directory>` embed component that lists an org's members (safe fields only), backed by a new directory endpoint.

**Architecture:** New `listDirectoryProfiles` safe-projection query + `directoryDisplayName` pure helper (`@playa-os/db`); a member-authed `GET /api/embed/v1/directory` (mirrors PLA-820's `/dues/me`); a `getDirectory(campKey)` embed-sdk helper; and a real `<playaos-directory>` element (sign-in gate → vanilla cards) replacing the placeholder stub.

**Tech Stack:** Drizzle (`@playa-os/db`), Hono (`services/api`), `@playa-os/portal-infra` (`authenticateEmbedSubmissionRequest`, `getPublicUrl`), embed-sdk vanilla custom element, Vitest (jsdom).

**Spec:** `docs/superpowers/specs/2026-07-04-embed-directory-slice1-design.md` · **Linear:** [PLA-804](https://linear.app/feelingmindful/issue/PLA-804)

---

## File structure

| File | Responsibility | Tested |
|---|---|---|
| `packages/db/src/queries/profiles.ts` (modify) | `directoryDisplayName` + `listDirectoryProfiles` | vitest |
| `packages/db/src/queries/__tests__/…` or co-located `.test.ts` | pure helper + query | vitest |
| `services/api/src/routes/embed/directory.ts` | `GET /directory` endpoint | vitest |
| `services/api/src/routes/embed/__tests__/directory.test.ts` | auth / mapping / no-PII | vitest |
| `services/api/src/index.ts` (modify) | register `/api/embed/v1/directory` | — |
| `packages/embed-sdk/src/directory.ts` | `getDirectory` helper | vitest |
| `packages/embed-sdk/src/__tests__/directory.test.ts` | helper fetch/auth/error | vitest |
| `packages/embed-sdk/src/index.ts` (modify `PlayaosDirectoryElement`) | real directory element | vitest (jsdom) |
| `packages/embed-sdk/src/__tests__/index.test.ts` (extend) | element behavior | vitest |

---

### Task 1: `directoryDisplayName` + `listDirectoryProfiles`

**Files:**
- Modify: `packages/db/src/queries/profiles.ts`
- Test: co-located `packages/db/src/queries/profiles.test.ts` (create if absent; else the existing test file)

**Dependencies:** None

**Verification:** `pnpm vitest run packages/db/src/queries/profiles.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-804 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it, vi } from "vitest";
import { directoryDisplayName } from "./profiles";

describe("directoryDisplayName", () => {
  it("shortens to First L. by default", () => {
    expect(directoryDisplayName("Ada Lovelace", null, "name")).toBe("Ada L.");
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", null)).toBe("Ada L.");
  });
  it("single word or empty", () => {
    expect(directoryDisplayName("Ada", null, "name")).toBe("Ada");
    expect(directoryDisplayName("", null, "name")).toBe("Unknown");
  });
  it("playa_name prefers playaName, falls back to short", () => {
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", "playa_name")).toBe("Sparkle");
    expect(directoryDisplayName("Ada Lovelace", null, "playa_name")).toBe("Ada L.");
  });
  it("both combines", () => {
    expect(directoryDisplayName("Ada Lovelace", "Sparkle", "both")).toBe('Ada L. "Sparkle"');
    expect(directoryDisplayName("Ada Lovelace", null, "both")).toBe("Ada L.");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/db/src/queries/profiles.test.ts`
Expected: FAIL — `directoryDisplayName` not exported.

- [ ] **Step 3: Add the helper + query to `profiles.ts`**

Ensure these imports exist at the top (add any missing): `import { and, asc, eq, inArray, sql } from "drizzle-orm";` and the `profiles` schema import + the `db` client import already used by `listProfiles`.

```ts
/** Directory display name — exact parity with the portal's getDirectoryDisplayName
 *  (member/directory/page.tsx). "First L." default; playa_name / both variants. */
export function directoryDisplayName(
  name: string | null,
  playaName: string | null,
  preference: string | null,
): string {
  const parts = (name || "").trim().split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  switch (preference) {
    case "playa_name":
      return playaName?.trim() || shortName;
    case "both":
      return playaName?.trim() ? `${shortName} "${playaName.trim()}"` : shortName;
    default:
      return shortName;
  }
}

export interface DirectoryProfileRow {
  id: string;
  name: string | null;
  playaName: string | null;
  directoryNameDisplay: string | null;
  profilePhotoPath: string | null;
  homeCity: string | null;
  role: string | null;
  adminTitle: string | null;
  is747: boolean;
}

const DIRECTORY_ROLES = ["member", "admin", "super_admin"];

/** Safe-projection directory list for an org. Selects ONLY display-safe columns (no PII).
 *  Excludes test accounts; restricts to directory roles; name-ordered. */
export async function listDirectoryProfiles(orgId: string): Promise<DirectoryProfileRow[]> {
  return db
    .select({
      id: profiles.id,
      name: profiles.name,
      playaName: profiles.playaName,
      directoryNameDisplay: profiles.directoryNameDisplay,
      profilePhotoPath: profiles.profilePhotoPath,
      homeCity: profiles.homeCity,
      role: profiles.role,
      adminTitle: profiles.adminTitle,
      is747: sql<boolean>`coalesce((${profiles.customFields} ->> 'is747Alumni')::boolean, false)`,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.role, DIRECTORY_ROLES),
        eq(profiles.isTestAccount, false),
      ),
    )
    .orderBy(asc(profiles.name));
}
```

- [ ] **Step 4: Add a `listDirectoryProfiles` query test** (append)

```ts
const dbMock = vi.hoisted(() => {
  const orderBy = vi.fn().mockResolvedValue([
    { id: "p1", name: "Ada Lovelace", playaName: null, directoryNameDisplay: "name", profilePhotoPath: null, homeCity: "SF", role: "member", adminTitle: null, is747: false },
  ]);
  const where = vi.fn(() => ({ orderBy }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return { select, from, where, orderBy };
});
vi.mock("@playa-os/db/client", () => ({ db: { select: (...a: unknown[]) => dbMock.select(...a) } }));
vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "id", name: "name", playaName: "playa", directoryNameDisplay: "dnd", profilePhotoPath: "pp", homeCity: "hc", role: "role", adminTitle: "at", customFields: "cf", orgId: "org", isTestAccount: "ita" } }));

import { listDirectoryProfiles } from "./profiles";

describe("listDirectoryProfiles", () => {
  it("returns the org's safe rows", async () => {
    const rows = await listDirectoryProfiles("org-1");
    expect(rows[0]).toMatchObject({ id: "p1", homeCity: "SF" });
    expect(dbMock.where).toHaveBeenCalled();
    expect(dbMock.orderBy).toHaveBeenCalled();
  });
});
```

Note: adjust the mock chain to the file's real `db` import specifier (`listProfiles` uses `db.query.*`; `listDirectoryProfiles` uses `db.select().from().where().orderBy()`). If `profiles.ts` imports `db` from a different path, mock that path. The source is authoritative — make it green without weakening the assertion.

- [ ] **Step 5: Run tests + commit**

Run: `pnpm vitest run packages/db/src/queries/profiles.test.ts` → Expected: PASS.
```bash
git add packages/db/src/queries/profiles.ts packages/db/src/queries/profiles.test.ts
git commit -m "feat(PLA-804): directoryDisplayName + listDirectoryProfiles safe projection"
```

---

### Task 2: `GET /api/embed/v1/directory` endpoint

**Files:**
- Create: `services/api/src/routes/embed/directory.ts`
- Create: `services/api/src/routes/embed/__tests__/directory.test.ts`
- Modify: `services/api/src/index.ts` (import + `app.route` near the other embed routes)

**Dependencies:** Task 1

**Verification:** `pnpm vitest run services/api/src/routes/embed/__tests__/directory.test.ts` **and** `pnpm --filter @playa-os/api run build`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-804 with vitest + build output.

- [ ] **Step 1: Pin the photo bucket** — read `apps/portal/src/app/api/member/profile/photo/route.ts` and note its `const BUCKET = "…"` value; use that literal for `PHOTO_BUCKET` below. Also confirm the `@playa-os/db` export specifier for `listDirectoryProfiles`/`directoryDisplayName` by checking how `services/api/src/routes/embed/dues.ts` imports `getDuesStatus` (it uses `@playa-os/db`).

- [ ] **Step 2: Write the failing test**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const listMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({
  listDirectoryProfiles: (...a: unknown[]) => listMock(...a),
  directoryDisplayName: (name: string) => `${name.split(" ")[0]} X.`,
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getPublicUrl: (_b: string, p: string) => `https://cdn/${p}` }));

import { embedDirectory } from "../directory";

beforeEach(() => { auth.fn.mockReset(); listMock.mockReset(); });

describe("GET /api/embed/v1/directory", () => {
  it("returns mapped members with no PII", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([
      { id: "p1", name: "Ada Lovelace", playaName: null, directoryNameDisplay: "name", profilePhotoPath: "p1.jpg", homeCity: "SF", role: "member", adminTitle: null, is747: true, email: "ada@x.com" },
    ]);
    const res = await embedDirectory.request("/");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([{ displayName: "Ada X.", photoUrl: "https://cdn/p1.jpg", homeCity: "SF", role: "member", adminTitle: null, is747: true }]);
    expect(JSON.stringify(body)).not.toContain("ada@x.com"); // no PII leaks even if the row carries it
    expect(listMock).toHaveBeenCalledWith("org-1");
  });
  it("401 on auth failure", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "bad", status: 401 });
    expect((await embedDirectory.request("/")).status).toBe(401);
  });
  it("401 when profileId is null (anonymous)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, error: null });
    expect((await embedDirectory.request("/")).status).toBe(401);
  });
  it("photoUrl is null when there is no photo", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([{ id: "p1", name: "Bo", playaName: null, directoryNameDisplay: "name", profilePhotoPath: null, homeCity: null, role: "member", adminTitle: null, is747: false }]);
    const body = await (await embedDirectory.request("/")).json();
    expect(body[0].photoUrl).toBeNull();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run services/api/src/routes/embed/__tests__/directory.test.ts`
Expected: FAIL — cannot find `../directory`.

- [ ] **Step 4: Write the endpoint**

`services/api/src/routes/embed/directory.ts` (use the pinned `PHOTO_BUCKET` from Step 1):
```ts
import type { NextRequest } from "next/server";

import { directoryDisplayName, listDirectoryProfiles } from "@playa-os/db";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { getPublicUrl } from "@playa-os/portal-infra/storage/client";
import { Hono } from "hono";
import { z } from "zod";

const PHOTO_BUCKET = "<pinned in Step 1>";

const DirectoryMemberSchema = z.object({
  displayName: z.string(),
  photoUrl: z.string().nullable(),
  homeCity: z.string().nullable(),
  role: z.string(),
  adminTitle: z.string().nullable(),
  is747: z.boolean(),
});

const embedDirectory = new Hono();

embedDirectory.get("/", async (c) => {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  if (!auth.profileId) return c.json({ error: "Member authentication required", code: "member_required" }, 401);

  const rows = await listDirectoryProfiles(auth.orgId);
  const members = rows.map((r) =>
    DirectoryMemberSchema.parse({
      displayName: directoryDisplayName(r.name, r.playaName, r.directoryNameDisplay),
      photoUrl: r.profilePhotoPath ? getPublicUrl(PHOTO_BUCKET, r.profilePhotoPath) : null,
      homeCity: r.homeCity,
      role: r.role ?? "member",
      adminTitle: r.adminTitle,
      is747: r.is747,
    }),
  );
  return c.json(members, 200);
});

export { embedDirectory };
```

- [ ] **Step 5: Register in `services/api/src/index.ts`**

```ts
import { embedDirectory } from "./routes/embed/directory";
// ...
app.route("/api/embed/v1/directory", embedDirectory);
```

- [ ] **Step 6: Run test + build + commit**

Run: `pnpm vitest run services/api/src/routes/embed/__tests__/directory.test.ts` → Expected: 4 PASS.
Run: `pnpm --filter @playa-os/api run build` → Expected: clean.
```bash
git add services/api/src/routes/embed/directory.ts services/api/src/routes/embed/__tests__/directory.test.ts services/api/src/index.ts
git commit -m "feat(PLA-804): member-authed GET /api/embed/v1/directory endpoint"
```

---

### Task 3: `getDirectory` embed-sdk helper

**Files:**
- Create: `packages/embed-sdk/src/directory.ts`
- Create: `packages/embed-sdk/src/__tests__/directory.test.ts`

**Dependencies:** None (endpoint mocked in tests)

**Verification:** `pnpm vitest run packages/embed-sdk/src/__tests__/directory.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-804 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ ensureFreshToken: vi.fn().mockResolvedValue("tok-1") }));
import { ensureFreshToken } from "../auth";
import { EmbedDirectoryError, getDirectory } from "../directory";

afterEach(() => vi.restoreAllMocks());

describe("getDirectory", () => {
  it("fetches with token + camp key and returns the list", async () => {
    const rows = [{ displayName: "Ada X.", photoUrl: null, homeCity: "SF", role: "member", adminTitle: null, is747: false }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(rows), { status: 200 }));
    const res = await getDirectory("camp-1");
    expect(ensureFreshToken).toHaveBeenCalledWith("camp-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.playaos.app/api/embed/v1/directory");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok-1", "X-Camp-Key": "camp-1" });
    expect(res).toEqual(rows);
  });
  it("throws EmbedDirectoryError on non-ok", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));
    await expect(getDirectory("camp-1")).rejects.toBeInstanceOf(EmbedDirectoryError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/directory.test.ts`
Expected: FAIL — cannot find `../directory`.

- [ ] **Step 3: Write the helper**

```ts
import { ensureFreshToken } from "./auth";
import { EMBED_API_BASE } from "./config";

export interface DirectoryMember {
  displayName: string;
  photoUrl: string | null;
  homeCity: string | null;
  role: string;
  adminTitle: string | null;
  is747: boolean;
}

export class EmbedDirectoryError extends Error {
  constructor(public readonly status: number) {
    super(`directory request failed: ${status}`);
    this.name = "EmbedDirectoryError";
  }
}

/** Fetch the popup-authenticated member's org directory. Triggers the auth popup if needed. */
export async function getDirectory(campKey: string): Promise<DirectoryMember[]> {
  const token = await ensureFreshToken(campKey);
  const res = await fetch(`${EMBED_API_BASE}/directory`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDirectoryError(res.status);
  return (await res.json()) as DirectoryMember[];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/directory.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/embed-sdk/src/directory.ts packages/embed-sdk/src/__tests__/directory.test.ts
git commit -m "feat(PLA-804): getDirectory embed-sdk helper"
```

---

### Task 4: `<playaos-directory>` element (replace the stub)

**Files:**
- Modify: `packages/embed-sdk/src/index.ts` (`PlayaosDirectoryElement`)
- Modify: `packages/embed-sdk/src/__tests__/index.test.ts` (extend)

**Dependencies:** Task 3

**Verification:** `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts` **and** `pnpm --filter @playaos/embed-sdk run build`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-804 with vitest + build output.

- [ ] **Step 1: Read the stub + the dues element** — read `PlayaosDirectoryElement` (the placeholder, ~`:218`) and `PlayaosDuesElement`'s sign-in-button pattern in `packages/embed-sdk/src/index.ts`, plus the `<playaos-dues>` tests + `renderDuesWithKey` helper in `__tests__/index.test.ts`. Reuse the same shadow-root accessor (`this.shadow` / `this.shadowRoot` — whichever the real base uses), the `camp-key` accessor, and the test harness pattern. `getMyDuesStatus` is imported statically at the top of index.ts — add `import { getDirectory } from "./directory"` the same way.

- [ ] **Step 2: Write the failing test** (append to `index.test.ts`, matching the real harness — adapt `renderDuesWithKey`→a directory equivalent and the shadow accessor to the file)

```ts
describe("<playaos-directory>", () => {
  it("shows a sign-in button, then renders member cards on success", async () => {
    vi.mocked(getDirectory).mockResolvedValueOnce([
      { displayName: "Ada X.", photoUrl: null, homeCity: "SF", role: "member", adminTitle: null, is747: true },
      { displayName: "Bo Y.", photoUrl: "https://cdn/b.jpg", homeCity: null, role: "admin", adminTitle: "Lead", is747: false },
    ]);
    const el = renderDirectoryWithKey("camp-1", configWithDirectory); // build via the real harness
    const btn = el.shadowRoot.querySelector("[data-testid='directory-signin']");
    expect(btn).toBeTruthy();
    btn.click();
    await vi.waitFor(() => {
      expect(el.shadowRoot.querySelectorAll("[data-testid='directory-card']").length).toBe(2);
    });
    expect(el.shadowRoot.querySelector("[data-testid='directory-list']").textContent).toContain("Ada X.");
  });
  it("shows the disabled message when features.directory is off", () => {
    const el = renderDirectoryWithKey("camp-1", configDirectoryOff);
    expect(el.shadowRoot.querySelector("[data-testid='directory-signin']")).toBeNull();
  });
});
```
(`getDirectory` must be `vi.mock("../directory", …)`-ed at the top of the file, like `../dues-status` is.)

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts`
Expected: FAIL — no `directory-signin`.

- [ ] **Step 4: Replace the `PlayaosDirectoryElement.render` stub body**

Keep the disabled-message branch (`!config.features.directory`). For the enabled branch, build (using the file's real `createElement`/shadow-root style; `root` = the shadow root or its container as the dues element uses):
```ts
const list = document.createElement("div");
list.setAttribute("data-testid", "directory-list");
list.setAttribute("aria-live", "polite");

const signInBtn = document.createElement("button");
signInBtn.type = "button";
signInBtn.setAttribute("data-testid", "directory-signin");
signInBtn.textContent = "Sign in to view the directory";

const campKey = this.getAttribute("camp-key") ?? "";

signInBtn.addEventListener("click", async () => {
  if (!campKey) { list.textContent = "Couldn't load the directory — please try again"; return; }
  signInBtn.disabled = true;
  const prev = signInBtn.textContent;
  signInBtn.textContent = "Loading…";
  try {
    const members = await getDirectory(campKey);
    signInBtn.hidden = true;
    list.textContent = "";
    if (members.length === 0) {
      list.textContent = "No members to show.";
      return;
    }
    for (const m of members) {
      const card = document.createElement("div");
      card.setAttribute("data-testid", "directory-card");
      const avatar = document.createElement(m.photoUrl ? "img" : "div");
      if (m.photoUrl) {
        (avatar as HTMLImageElement).src = m.photoUrl;
        (avatar as HTMLImageElement).alt = "";
      } else {
        avatar.textContent = (m.displayName.trim()[0] ?? "?").toUpperCase();
      }
      const name = document.createElement("div");
      name.textContent = m.displayName;
      const meta = document.createElement("div");
      meta.textContent = [m.adminTitle ?? m.role, m.homeCity].filter(Boolean).join(" · ");
      card.append(avatar, name, meta);
      if (m.is747) {
        const badge = document.createElement("span");
        badge.textContent = "747";
        card.appendChild(badge);
      }
      list.appendChild(card);
    }
  } catch {
    signInBtn.disabled = false;
    signInBtn.textContent = prev;
    list.textContent = "Couldn't load the directory — please try again";
  }
});

root.append(signInBtn, list); // match the real shadow-root append the dues element uses
```

- [ ] **Step 5: Run test + build + commit**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts` → Expected: existing tests + the new directory tests PASS. Adapt the test harness specifics (`renderDirectoryWithKey`, shadow accessor) to the file's real helpers.
Run: `pnpm --filter @playaos/embed-sdk run build` → Expected: clean.
```bash
git add packages/embed-sdk/src/index.ts packages/embed-sdk/src/__tests__/index.test.ts
git commit -m "feat(PLA-804): real <playaos-directory> element (sign-in gate → member cards)"
```

---

### Task 5: Full verification + PR

**Files:** none (verification gate)

**Dependencies:** Tasks 1–4

**Verification:** all of:
- `npx biome check services/api/src/routes/embed/directory.ts packages/embed-sdk/src/directory.ts packages/db/src/queries/profiles.ts` (0 errors)
- `pnpm vitest run packages/db/src/queries services/api/src/routes/embed packages/embed-sdk` (all pass)
- `pnpm --filter @playa-os/api run build` (clean)
- `pnpm --filter @playaos/embed-sdk run build` (clean)

**Approval Gate:** PR creation — controller approves opening the PR + adding the `merge-queue` label.

**Linear Sync:** Comment on PLA-804 with full verification output + PR URL; mark done only after CI green + merged.

- [ ] **Step 1: Run the full verification suite** (commands above); fix any failure at root cause.
- [ ] **Step 2: Push + open PR**

```bash
git push -u origin feat/pla-804-embed-directory-slice1
gh pr create --title "feat(PLA-804): embed <playaos-directory> Slice 1 — auth-gated member directory" \
  --body "Implements docs/superpowers/specs/2026-07-04-embed-directory-slice1-design.md. Slice 1 of PLA-804. Follow-ups: PLA-932 (search/filter), PLA-933 (detail/socials)."
gh pr edit <num> --add-label merge-queue
```

---

## Self-review

**Spec coverage:**
- `directoryDisplayName` + `listDirectoryProfiles` (safe projection, no PII, roles, isTestAccount, name-order) → Task 1 ✓
- `GET /directory` (auth, 401 null-profileId, Zod, no-PII, photoUrl public-url|null, register) → Task 2 ✓
- `getDirectory` helper (Bearer + X-Camp-Key, EmbedDirectoryError) → Task 3 ✓
- `<playaos-directory>` element (disabled-when-off, sign-in gate, cards w/ avatar-or-initials + 747, error re-enable) → Task 4 ✓
- tests incl. no-PII assertion; api + embed-sdk builds → Tasks 1–4, 5 ✓

**Placeholder scan:** the only intentional "read the file" placeholders are `PHOTO_BUCKET` (pinned in Task 2 Step 1 from the portal photo route) and the element harness/shadow-accessor names (Task 4 Step 1, from the real `index.ts`). Both are cases where the source is authoritative and inventing a value would be wrong. No `TBD`/`add error handling`/uncoded steps.

**Type consistency:** `DirectoryProfileRow` (Task 1) → consumed by the endpoint map (Task 2); the endpoint's JSON shape = `DirectoryMember` (Task 3 helper) = the element's per-card fields (Task 4): `displayName, photoUrl(string|null), homeCity(string|null), role, adminTitle(string|null), is747`. `listDirectoryProfiles(orgId)` / `directoryDisplayName(name,playaName,preference)` / `getDirectory(campKey)` signatures identical across definition + call sites. `EMBED_API_BASE` reused from `config.ts` (PLA-820). `authenticateEmbedSubmissionRequest` result (`{orgId, profileId, error, status}`) used as in `dues.ts`.
