# Embed `<playaos-dues>` Slice 2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `npx skills use Finesssee/linear-cli@subagent-driven-development` (recommended) or `npx skills use Finesssee/linear-cli@executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Add a member popup-auth-gated paid-status section to the `<playaos-dues>` embed component, backed by a new member-authed dues-status endpoint.

**Architecture:** Augment model — keep the anonymous Givebutter pay widget; add (1) a new `GET /api/embed/v1/dues/me` endpoint (auth via `authenticateEmbedSubmissionRequest`, returns the caller's own dues status), (2) a `getMyDuesStatus(campKey)` SDK helper, (3) an auth-gated status section in the element that hides the pay widget when paid.

**Tech Stack:** Hono (services/api), `@playa-os/portal-infra/embed/auth`, `getDuesStatus` (`@playa-os/db`), embed-sdk vanilla custom element (`packages/embed-sdk`), Vitest (jsdom).

**Spec:** `docs/superpowers/specs/2026-07-04-embed-dues-slice2-auth-gate-paid-status-design.md` · **Linear:** [PLA-820](https://linear.app/feelingmindful/issue/PLA-820)

---

## File structure

| File | Responsibility | Tested |
|---|---|---|
| `services/api/src/routes/embed/dues.ts` | new `GET /me` member dues-status endpoint | vitest |
| `services/api/src/routes/embed/__tests__/dues.test.ts` | endpoint auth + status + edge cases | vitest |
| `services/api/src/index.ts` (modify) | register `app.route("/api/embed/v1/dues", embedDues)` | — |
| `packages/embed-sdk/src/dues-status.ts` | `getMyDuesStatus(campKey)` helper | vitest |
| `packages/embed-sdk/src/__tests__/dues-status.test.ts` | helper fetch/auth/error | vitest |
| `packages/embed-sdk/src/index.ts` (modify `PlayaosDuesElement`) | auth-gated status section | vitest (jsdom) |
| `packages/embed-sdk/src/__tests__/index.test.ts` (extend) | status-section behavior | vitest |

---

### Task 1: `GET /api/embed/v1/dues/me` endpoint

**Files:**
- Create: `services/api/src/routes/embed/dues.ts`
- Create: `services/api/src/routes/embed/__tests__/dues.test.ts`
- Modify: `services/api/src/index.ts` (imports + `app.route` registration, near line 89-91)

**Dependencies:** None

**Verification:** `pnpm vitest run services/api/src/routes/embed/__tests__/dues.test.ts` **and** `pnpm --filter @playa-os/api run build`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-820 with the vitest + build result.

- [ ] **Step 1: Write the failing test** (mirrors `waivers.test.ts` mock style)

`services/api/src/routes/embed/__tests__/dues.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { fn: vi.fn() };
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const getDuesStatusMock = vi.fn();
vi.mock("@playa-os/db/queries", () => ({ getDuesStatus: (...a: unknown[]) => getDuesStatusMock(...a) }));

import { embedDues } from "../dues";

beforeEach(() => {
  auth.fn.mockReset();
  getDuesStatusMock.mockReset();
});

describe("GET /api/embed/v1/dues/me", () => {
  it("returns the caller's own dues status", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", ip: "1.2.3.4", error: null });
    getDuesStatusMock.mockResolvedValue([
      { userId: "prof-1", year: 2026, paymentStatus: "paid", amountOwed: "100.00", amountPaid: "100.00", balance: "0.00" },
    ]);
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      paymentStatus: "paid", year: 2026, amountOwed: "100.00", amountPaid: "100.00", balance: "0.00",
    });
    expect(getDuesStatusMock).toHaveBeenCalledWith("org-1", { userId: "prof-1" });
  });

  it("401 when auth fails", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid or expired token", status: 401 });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
  });

  it("401 when the token is anonymous (no profileId)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
  });

  it("returns null paymentStatus when the member has no dues row", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", ip: "1.2.3.4", error: null });
    getDuesStatusMock.mockResolvedValue([]);
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ paymentStatus: null, year: null, amountOwed: null, amountPaid: null, balance: null });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run services/api/src/routes/embed/__tests__/dues.test.ts`
Expected: FAIL — cannot find module `../dues`.

- [ ] **Step 3: Write the endpoint**

First confirm the `getDuesStatus` import path by reading `services/api/src/routes/v1/dues.ts` (it already imports `getDuesStatus`) — use the SAME import specifier below (shown as `@playa-os/db/queries`; adjust if v1/dues.ts differs).

`services/api/src/routes/embed/dues.ts`:
```ts
import type { NextRequest } from "next/server";

import { getDuesStatus } from "@playa-os/db/queries";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";

/**
 * Member-facing embed dues status. Auth = the ES256 popup token via
 * authenticateEmbedSubmissionRequest (X-Camp-Key + Bearer). Returns the caller's OWN
 * latest-year dues status; the org + member come from the verified token, never a param.
 */
const embedDues = new Hono();

embedDues.get("/me", async (c) => {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }
  if (!auth.profileId) {
    return c.json({ error: "Member authentication required", code: "member_required" }, 401);
  }

  const rows = await getDuesStatus(auth.orgId, { userId: auth.profileId });
  const row = rows[0]; // view is ordered desc(year) → latest year first

  return c.json(
    {
      paymentStatus: row?.paymentStatus ?? null,
      year: row?.year ?? null,
      amountOwed: row?.amountOwed ?? null,
      amountPaid: row?.amountPaid ?? null,
      balance: row?.balance ?? null,
    },
    200,
  );
});

export { embedDues };
```

- [ ] **Step 4: Register the route in `services/api/src/index.ts`**

Add the import alongside the other embed imports, and the route alongside the others (after `app.route("/api/embed/v1/members", embedMembers);`):
```ts
import { embedDues } from "./routes/embed/dues";
// ...
app.route("/api/embed/v1/dues", embedDues);
```
(Confirm `/api/embed/v1/dues` isn't already registered — the admin dues list is under `/api/embed/v1/admin/dues`, so this path is free.)

- [ ] **Step 5: Run test + build to verify**

Run: `pnpm vitest run services/api/src/routes/embed/__tests__/dues.test.ts`
Expected: PASS (4 tests).
Run: `pnpm --filter @playa-os/api run build`
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add services/api/src/routes/embed/dues.ts services/api/src/routes/embed/__tests__/dues.test.ts services/api/src/index.ts
git commit -m "feat(PLA-820): member-authed GET /api/embed/v1/dues/me endpoint"
```

---

### Task 2: `getMyDuesStatus` SDK helper

**Files:**
- Create: `packages/embed-sdk/src/dues-status.ts`
- Create: `packages/embed-sdk/src/__tests__/dues-status.test.ts`

**Dependencies:** None (independent of Task 1; the endpoint it calls is mocked in tests)

**Verification:** `pnpm vitest run packages/embed-sdk/src/__tests__/dues-status.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-820 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

`packages/embed-sdk/src/__tests__/dues-status.test.ts`:
```ts
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ ensureFreshToken: vi.fn().mockResolvedValue("tok-123") }));

import { ensureFreshToken } from "../auth";
import { EmbedDuesError, getMyDuesStatus } from "../dues-status";

afterEach(() => vi.restoreAllMocks());

describe("getMyDuesStatus", () => {
  it("sends the fresh token + camp key and returns the parsed status", async () => {
    const body = { paymentStatus: "unpaid", year: 2026, amountOwed: "80.00", amountPaid: "0.00", balance: "80.00" };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(body), { status: 200 }),
    );
    const res = await getMyDuesStatus("camp-1");
    expect(ensureFreshToken).toHaveBeenCalledWith("camp-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.playaos.app/api/embed/v1/dues/me");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer tok-123",
      "X-Camp-Key": "camp-1",
    });
    expect(res).toEqual(body);
  });

  it("throws EmbedDuesError on a non-ok response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));
    await expect(getMyDuesStatus("camp-1")).rejects.toBeInstanceOf(EmbedDuesError);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/dues-status.test.ts`
Expected: FAIL — cannot find module `../dues-status`.

- [ ] **Step 3: Write the helper**

`packages/embed-sdk/src/dues-status.ts`:
```ts
import { ensureFreshToken } from "./auth";

const EMBED_API_BASE = "https://api.playaos.app/api/embed/v1";

export interface MyDuesStatus {
  paymentStatus: string | null;
  year: number | null;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string | null;
}

export class EmbedDuesError extends Error {
  constructor(public readonly status: number) {
    super(`dues status request failed: ${status}`);
    this.name = "EmbedDuesError";
  }
}

/** Fetch the popup-authenticated member's own dues status. Triggers the auth popup via
 *  ensureFreshToken if the session is missing/expiring. */
export async function getMyDuesStatus(campKey: string): Promise<MyDuesStatus> {
  const token = await ensureFreshToken(campKey);
  const res = await fetch(`${EMBED_API_BASE}/dues/me`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDuesError(res.status);
  return (await res.json()) as MyDuesStatus;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/dues-status.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/embed-sdk/src/dues-status.ts packages/embed-sdk/src/__tests__/dues-status.test.ts
git commit -m "feat(PLA-820): getMyDuesStatus embed-sdk helper"
```

---

### Task 3: Element auth-gated status section

**Files:**
- Modify: `packages/embed-sdk/src/index.ts` (`PlayaosDuesElement`)
- Modify: `packages/embed-sdk/src/__tests__/index.test.ts` (extend)

**Dependencies:** Task 2 (`getMyDuesStatus`)

**Verification:** `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts` **and** `pnpm --filter @playaos/embed-sdk run build` (or the package's build script)

**Approval Gate:** none

**Linear Sync:** Comment on PLA-820 with the vitest + build result.

- [ ] **Step 1: Read the current element + test harness**

Read `packages/embed-sdk/src/index.ts` (`PlayaosDuesElement.render`, ~line 106-155) and `packages/embed-sdk/src/__tests__/index.test.ts` to match the exact shadow-DOM construction style (the file uses `document.createElement` + `shadowRoot.append`; mirror it — do NOT switch to `innerHTML`). Note how the tests instantiate the element and read `shadowRoot`.

- [ ] **Step 2: Write the failing test** (append to `index.test.ts`, matching its element-instantiation pattern)

```ts
// Extend the existing "<playaos-dues>" describe. `mount()` is the file's existing helper to
// create + connect the element with a stubbed config; reuse it (read the file for its exact name).
describe("<playaos-dues> dues status", () => {
  it("renders a sign-in button and shows paid status on success, hiding the widget", async () => {
    vi.doMock("../dues-status", () => ({
      getMyDuesStatus: vi.fn().mockResolvedValue({
        paymentStatus: "paid", year: 2026, amountOwed: "100.00", amountPaid: "100.00", balance: "0.00",
      }),
    }));
    const el = await mount({ campKey: "camp-1" }); // use the file's real mount helper
    const button = el.shadowRoot!.querySelector<HTMLButtonElement>("[data-testid='dues-status-signin']");
    expect(button).toBeTruthy();
    button!.click();
    await vi.waitFor(() => {
      expect(el.shadowRoot!.querySelector("[data-testid='dues-status-result']")?.textContent).toContain("Paid");
    });
    expect(el.shadowRoot!.querySelector("[data-testid='dues-widget-group']")?.getAttribute("hidden")).not.toBeNull();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts`
Expected: FAIL — no `dues-status-signin` element.

- [ ] **Step 4: Add the status section to `PlayaosDuesElement.render`**

In `PlayaosDuesElement.render(config)`, after the Givebutter widget group is built, wrap that group in a container with `data-testid="dues-widget-group"` (so it can be hidden), and append a status section. Use the file's existing `createElement` style. Concrete logic to add:

```ts
// --- auth-gated dues status section ---
const statusSection = document.createElement("div");
statusSection.className = "playaos-dues-status";

const signInBtn = document.createElement("button");
signInBtn.type = "button";
signInBtn.dataset.testid = "dues-status-signin";
signInBtn.textContent = "Sign in to check your dues status";

const result = document.createElement("div");
result.dataset.testid = "dues-status-result";

signInBtn.addEventListener("click", async () => {
  signInBtn.disabled = true;
  const prev = signInBtn.textContent;
  signInBtn.textContent = "Checking…";
  try {
    const { getMyDuesStatus } = await import("./dues-status.ts");
    const s = await getMyDuesStatus(this.campKey); // use however the element already holds camp-key
    if (s.paymentStatus === "paid") {
      result.textContent = "Paid ✓";
      widgetGroup.setAttribute("hidden", ""); // reference to the wrapped widget-group element
    } else if (s.paymentStatus === "partial") {
      result.textContent = `You've paid $${s.amountPaid ?? "0"} of $${s.amountOwed ?? "0"} — $${s.balance ?? "0"} remaining`;
    } else if (s.paymentStatus === "unpaid") {
      result.textContent = `You owe $${s.amountOwed ?? "0"}`;
    } else {
      result.textContent = "No dues on file for your account";
    }
    signInBtn.hidden = true;
  } catch {
    result.textContent = "Couldn't load your status — please try again";
    signInBtn.disabled = false;
    signInBtn.textContent = prev;
  }
});

statusSection.append(signInBtn, result);
shadowRoot.append(statusSection); // match the file's actual shadow-root variable
```

Notes for the implementer:
- Match the file's real variable names (`shadowRoot`, the widget-group element, the camp-key accessor). Wrap the existing widget mount output in an element you can call `setAttribute("hidden","")` on, tagged `data-testid="dues-widget-group"`.
- Prefer a static import `import { getMyDuesStatus } from "./dues-status.ts"` at the top if the file's import style allows (the dynamic `import()` above is only to keep the diff local — use whichever matches the file).
- Never let a status error touch the Givebutter widget (the `catch` only updates the status UI).

- [ ] **Step 5: Run test + build to verify**

Run: `pnpm vitest run packages/embed-sdk/src/__tests__/index.test.ts`
Expected: PASS (existing tests + the new status test). Adjust the test's `mount`/mock specifics to the file's real harness if needed — the element source is authoritative.
Run: `pnpm --filter @playaos/embed-sdk run build` (confirm the package name + build script in `packages/embed-sdk/package.json`).
Expected: clean.

- [ ] **Step 6: Commit**

```bash
git add packages/embed-sdk/src/index.ts packages/embed-sdk/src/__tests__/index.test.ts
git commit -m "feat(PLA-820): auth-gated dues status section in <playaos-dues>"
```

---

### Task 4: Full verification + PR

**Files:** none (verification gate)

**Dependencies:** Tasks 1–3

**Verification:** all of:
- `npx biome check services/api/src/routes/embed/dues.ts packages/embed-sdk/src/dues-status.ts` (0 errors)
- `pnpm vitest run services/api/src/routes/embed packages/embed-sdk` (all pass)
- `pnpm --filter @playa-os/api run build` (clean)
- `pnpm --filter @playaos/embed-sdk run build` (clean)

**Approval Gate:** PR creation — controller approves opening the PR + adding the `merge-queue` label.

**Linear Sync:** Comment on PLA-820 with the full verification output + PR URL; mark done only after CI is green + merged.

- [ ] **Step 1: Run the full verification suite** (commands above); fix any failure at root cause.
- [ ] **Step 2: Push + open PR**

```bash
git push -u origin feat/pla-820-embed-dues-slice2
gh pr create --title "feat(PLA-820): embed <playaos-dues> Slice 2 — auth gate + paid-status" \
  --body "Implements docs/superpowers/specs/2026-07-04-embed-dues-slice2-auth-gate-paid-status-design.md. Closes PLA-820."
gh pr edit <num> --add-label merge-queue
```

---

## Self-review

**Spec coverage:**
- new `GET /dues/me` (authenticateEmbedSubmissionRequest, profileId-required, latest-year, null-when-none) → Task 1 ✓
- `getMyDuesStatus` (ensureFreshToken + Bearer + X-Camp-Key) → Task 2 ✓
- element auth-gated status section (paid → hide widget; error → widget untouched) → Task 3 ✓
- tests: API (own/401/anon/no-dues), helper (success/error/headers), element (button→status→hide) → Tasks 1-3 ✓
- registration in index.ts → Task 1 Step 4 ✓

**Placeholder scan:** none — code is concrete. Three "read the file / match the real harness" notes (getDuesStatus import path in Task 1; the element's real variable names + `mount` helper in Task 3) require reading one file each; the source is authoritative there by design (embed-sdk element internals + the exact query import can't be invented safely).

**Type consistency:** `MyDuesStatus` (Task 2) fields = the endpoint's JSON shape (Task 1) = `getDuesStatus` row fields (`paymentStatus/year/amountOwed/amountPaid/balance`, amounts nullable strings). `getMyDuesStatus(campKey)` / `EmbedDuesError` defined in Task 2, consumed in Task 3. `authenticateEmbedSubmissionRequest` result (`{orgId, profileId, error, status}`) used consistently in Task 1 + its test.
