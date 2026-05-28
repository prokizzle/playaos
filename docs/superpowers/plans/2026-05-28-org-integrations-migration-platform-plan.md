# Org Integrations migration to platform — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Relocate the org-credential integration admin UIs (Givebutter, outbound Webhooks, Crowded) from the camp portal to the platform console (`/orgs/[orgId]/integrations`), implemented as **platform server actions** that query `db` from `@playa-os/db` (and reuse `@playa-os/db` / `@playa-os/portal-data` helpers, e.g. the `givebutter_integrations` CRUD) directly, and remove the now-duplicate portal OAuth-clients surface.

**Architecture:** This slice follows the **canonical platform pattern** (confirmed against `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts` + `apps/platform/src/lib/platform-auth.ts`): **no tRPC, no REST api-client, no `appRouter` import**. Each portal `db`-direct server action is ported into a **platform server action** under `apps/platform/src/app/orgs/[orgId]/integrations/` that queries `db` from `@playa-os/db` directly (reusing the existing `givebutter_integrations` / `outbound_webhook_*` / `organizations.crowded*` helpers from `@playa-os/db` / `@playa-os/portal-data`). Every action takes the route `orgId`, resolves the caller via `requirePlatformUser()`, and authorizes through the shared `requireOrgAccess(orgId, user.id)` helper (owner OR super_admin of the **target** org), returning `{ success: false, error: "not_authorized" }` on `null`. The platform UI renders panels with the component-action prop pattern. The webhook receiver/delivery/HMAC internals and the `givebutter_integrations` / `outbound_webhook_*` / `organizations.crowded*` / `oauth_clients` schema are **unchanged** — only admin management UIs move. (Existing `services/api` tRPC `integrations` procedures stay as-is for the portal/MCP runtime; this slice does NOT depend on them.)

**Tech Stack:** `db` from `@playa-os/db` + Drizzle + Zod + `@playa-os/portal-data` helpers; Next.js Server/Client Components + `@playaos/ui-kit` in `apps/platform`; Vitest (mock `@playa-os/db` + `@/lib/platform-auth` + actions-as-props).

**Conventions (apply to every task):**
- Mutations are `"use server"` server actions under `apps/platform/src/app/orgs/[orgId]/integrations/`, query `db` from `@playa-os/db` directly (reuse `@playa-os/db` / `@playa-os/portal-data` helpers where they exist), take a route `orgId: string`, and call `requireOrgAccess(orgId, user.id)` first (after `requirePlatformUser()`).
- `requireOrgAccess` is **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1) in `apps/platform/src/lib/platform-auth.ts`. Reuse it — do NOT redefine it here.
- Masked-secret + secret-shown-once + https-only behaviors are preserved verbatim from the portal actions.
- Platform UI lives under `apps/platform/src/app/orgs/[orgId]/integrations/`, imports kit primitives from `@playaos/ui-kit`, and uses the component-action prop pattern (panel receives `actions` + `initial` props; the server `page.tsx` wires the server actions).
- Tests are failing-test-first (write test → run-fails → implement → run-passes → commit). Data/action tests mock `@playa-os/db` and `@/lib/platform-auth`; panel tests mock actions with `vi.fn()`.

**Verification gate (run before each commit that touches the named area):**
- `npx biome check` (0 errors)
- `pnpm --filter @playa-os/platform exec vitest run` / `pnpm --filter @playa-os/portal exec vitest run` (tests) as applicable
- `pnpm --filter @playa-os/platform run build` (after platform UI changes); `pnpm --filter @playa-os/portal run build` (after portal removals)

---

## C0 — Shared authz helper

### Task 0: Reuse `requireOrgAccess` (no work in this slice)

Every action in this plan authorizes as **owner OR super_admin of the target (route) org** via `requireOrgAccess(orgId, user.id)` from `apps/platform/src/lib/platform-auth.ts`. That helper is **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1).

- [ ] Confirm `requireOrgAccess` exists in `apps/platform/src/lib/platform-auth.ts`. If the org-admins slice has not landed yet, implement its Task 1 first (or copy it verbatim). Do NOT create a `services/api` authz helper or a tRPC procedure for the platform path.

Usage in every action below:

```ts
const user = await requirePlatformUser();
const org = await requireOrgAccess(orgId, user.id);
if (!org) return { success: false, error: "not_authorized" };
```

---

## C1 — Givebutter (relocates the #519 portal UI)

Port `givebutter-actions.ts` (`get` masked / `save` / `setActive` / `disconnect`) to **platform server actions** that query `db` from `@playa-os/db` directly (reusing the existing `givebutter_integrations` helpers), add a platform Givebutter panel, then remove the portal Givebutter surfaces.

### Task 1: Platform Givebutter data lib + server actions (`db`-direct, masked)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-data.ts`
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-actions.test.ts`

`givebutter-data.ts` reads/writes `givebutter_integrations` via `db` from `@playa-os/db` directly (masked status: never returns raw `apiKey`/`webhookSecret`). `givebutter-actions.ts` are `"use server"` actions that `requireOrgAccess` then delegate. No tRPC, no api-client.

**Step 1: Write the failing test** — `givebutter-actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
const gbFindFirst = vi.fn();
const orgFindFirst = vi.fn();
const insertOnConflict = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  db: {
    query: {
      givebutterIntegrations: { findFirst: (...a: unknown[]) => gbFindFirst(...a) },
      organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) },
    },
    insert: vi.fn(() => ({ values: vi.fn(() => ({ onConflictDoUpdate: (...a: unknown[]) => insertOnConflict(...a) })) })),
  },
  givebutterIntegrations: {},
  organizations: {},
}));

vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

import { getGivebutterStatusAction, saveGivebutterAction } from "./givebutter-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
  orgFindFirst.mockResolvedValue({ slug: "brc" });
});

describe("getGivebutterStatusAction", () => {
  it("masks credentials — never returns raw apiKey/webhookSecret", async () => {
    gbFindFirst.mockResolvedValue({ apiKey: "sk_live_secret1234", webhookSecret: "whatever", isActive: true });
    const result = await getGivebutterStatusAction(ORG);
    expect(result).toMatchObject({ connected: true, isActive: true, apiKeyLast4: "1234", webhookSecretSet: true });
    expect(JSON.stringify(result)).not.toContain("sk_live_secret1234");
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(getGivebutterStatusAction(ORG)).resolves.toMatchObject({ error: "not_authorized" });
  });
});

describe("saveGivebutterAction", () => {
  it("upserts on valid input (trims values)", async () => {
    insertOnConflict.mockResolvedValue(undefined);
    const result = await saveGivebutterAction(ORG, { apiKey: "  key-1 ", webhookSecret: " secret-1 " });
    expect(result).toEqual({ success: true });
    expect(insertOnConflict).toHaveBeenCalledTimes(1);
  });

  it("rejects empty credentials and does not write", async () => {
    const result = await saveGivebutterAction(ORG, { apiKey: "", webhookSecret: "secret" });
    expect(result).toEqual({ success: false, error: "API key and webhook secret are both required." });
    expect(insertOnConflict).not.toHaveBeenCalled();
  });
});
```

**Step 2: Run — confirm fail:** `pnpm --filter @playa-os/platform exec vitest run integrations/givebutter-actions`

**Step 3: Implement `givebutter-data.ts`:**

```ts
import "server-only";

import { db, givebutterIntegrations, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export interface GivebutterStatus {
  connected: boolean;
  isActive: boolean;
  apiKeyLast4: string;
  webhookSecretSet: boolean;
  webhookUrl: string;
}

async function buildWebhookUrl(orgId: string): Promise<string> {
  const org = await db.query.organizations.findFirst({ columns: { slug: true }, where: eq(organizations.id, orgId) });
  return org?.slug ? `https://${org.slug}.${BASE_DOMAIN}/api/webhooks/givebutter` : "";
}

/** Masked status — never returns the raw apiKey/webhookSecret. */
export async function getGivebutterStatus(orgId: string): Promise<GivebutterStatus> {
  const row = await db.query.givebutterIntegrations.findFirst({
    columns: { apiKey: true, webhookSecret: true, isActive: true },
    where: eq(givebutterIntegrations.orgId, orgId),
  });
  const webhookUrl = await buildWebhookUrl(orgId);
  if (!row) return { connected: false, isActive: false, apiKeyLast4: "", webhookSecretSet: false, webhookUrl };
  return {
    connected: true,
    isActive: row.isActive,
    apiKeyLast4: row.apiKey.slice(-4),
    webhookSecretSet: row.webhookSecret.length > 0,
    webhookUrl,
  };
}

/** Connect/replace credentials. Empty secret defeats signature verification → reject upstream. */
export async function saveGivebutter(orgId: string, apiKey: string, webhookSecret: string): Promise<void> {
  await db
    .insert(givebutterIntegrations)
    .values({ orgId, apiKey, webhookSecret, isActive: true })
    .onConflictDoUpdate({
      target: givebutterIntegrations.orgId,
      set: { apiKey, webhookSecret, isActive: true, updatedAt: new Date().toISOString() },
    });
}

export async function setGivebutterActive(orgId: string, isActive: boolean): Promise<void> {
  await db
    .update(givebutterIntegrations)
    .set({ isActive, updatedAt: new Date().toISOString() })
    .where(eq(givebutterIntegrations.orgId, orgId));
}

export async function disconnectGivebutter(orgId: string): Promise<void> {
  await db.delete(givebutterIntegrations).where(eq(givebutterIntegrations.orgId, orgId));
}
```

**Implement `givebutter-actions.ts`:**

```ts
"use server";

import { revalidatePath } from "next/cache";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  type GivebutterStatus,
  disconnectGivebutter,
  getGivebutterStatus,
  saveGivebutter,
  setGivebutterActive,
} from "./givebutter-data";

export type ActionResult = { success: true } | { success: false; error: string };

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function getGivebutterStatusAction(
  orgId: string,
): Promise<GivebutterStatus | { error: "not_authorized" }> {
  if (!(await authorize(orgId))) return { error: "not_authorized" };
  return getGivebutterStatus(orgId);
}

export async function saveGivebutterAction(
  orgId: string,
  input: { apiKey: string; webhookSecret: string },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  const apiKey = input.apiKey.trim();
  const webhookSecret = input.webhookSecret.trim();
  if (!apiKey || !webhookSecret) {
    return { success: false, error: "API key and webhook secret are both required." };
  }
  await saveGivebutter(orgId, apiKey, webhookSecret);
  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function setGivebutterActiveAction(orgId: string, isActive: boolean): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  await setGivebutterActive(orgId, isActive);
  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function disconnectGivebutterAction(orgId: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  await disconnectGivebutter(orgId);
  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}
```

**Step 4: Run — confirm pass:** `pnpm --filter @playa-os/platform exec vitest run integrations/givebutter-actions`

**Step 5: Verify + commit**

```bash
npx biome check apps/platform/src/app/orgs/[orgId]/integrations/
pnpm --filter @playa-os/platform exec tsc
git add apps/platform/src/app/orgs/\[orgId\]/integrations/givebutter-data.ts apps/platform/src/app/orgs/\[orgId\]/integrations/givebutter-actions.ts apps/platform/src/app/orgs/\[orgId\]/integrations/givebutter-actions.test.ts
git commit -m "feat(platform): Givebutter data lib + server actions (db-direct, masked)"
```

### Task 2: Platform Givebutter panel (component-action props)

Port `givebutter-panel.tsx` to the platform (drop the `useRouter().refresh()` portal pattern in favor of a parent `onChanged` refresh prop; keep masking + copy-webhook-url).

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.tsx`
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.test.tsx`

**Step 1: Write the failing test**

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GivebutterPanel } from "./givebutter-panel";

const baseInitial = { connected: false, isActive: false, apiKeyLast4: "", webhookSecretSet: false, webhookUrl: "https://brc.playaos.app/api/webhooks/givebutter" };

function makeActions() {
  return {
    save: vi.fn().mockResolvedValue({ success: true }),
    setActive: vi.fn().mockResolvedValue({ success: true }),
    disconnect: vi.fn().mockResolvedValue({ success: true }),
  };
}

describe("GivebutterPanel", () => {
  it("renders the webhook URL and disables submit until both fields are filled", () => {
    render(<GivebutterPanel actions={makeActions()} initial={baseInitial} />);
    expect(screen.getByText(baseInitial.webhookUrl)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /connect givebutter/i })).toBeDisabled();
  });

  it("masks credentials when connected (shows last4 + secret set, never raw)", () => {
    render(<GivebutterPanel actions={makeActions()} initial={{ ...baseInitial, connected: true, isActive: true, apiKeyLast4: "1234", webhookSecretSet: true }} />);
    expect(screen.getByText(/••••1234/)).toBeInTheDocument();
    expect(screen.getByText(/webhook secret set/i)).toBeInTheDocument();
  });

  it("calls save with the entered credentials", async () => {
    const actions = makeActions();
    render(<GivebutterPanel actions={actions} initial={baseInitial} />);
    fireEvent.change(screen.getByLabelText(/givebutter api key/i), { target: { value: "k-1" } });
    fireEvent.change(screen.getByLabelText(/webhook signing secret/i), { target: { value: "s-1" } });
    fireEvent.click(screen.getByRole("button", { name: /connect givebutter/i }));
    await waitFor(() => expect(actions.save).toHaveBeenCalledWith({ apiKey: "k-1", webhookSecret: "s-1" }));
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/givebutter-panel.test.tsx`
Expected: FAIL — `Cannot find module './givebutter-panel'`.

**Step 3: Write minimal implementation**

```tsx
"use client";

import { type FormEvent, useState } from "react";

import { Button, Field, Input } from "@playaos/ui-kit";
import { Check, Copy, Loader2 } from "lucide-react";

export interface GivebutterIntegrationStatus {
  connected: boolean;
  isActive: boolean;
  apiKeyLast4: string;
  webhookSecretSet: boolean;
  webhookUrl: string;
}

type VoidResult = { success: true } | { success: false; error: string };

export interface GivebutterPanelActions {
  save: (input: { apiKey: string; webhookSecret: string }) => Promise<VoidResult>;
  setActive: (isActive: boolean) => Promise<VoidResult>;
  disconnect: () => Promise<VoidResult>;
}

interface GivebutterPanelProps {
  actions: GivebutterPanelActions;
  initial: GivebutterIntegrationStatus;
  onChanged?: () => void;
}

export function GivebutterPanel({ actions, initial, onChanged }: GivebutterPanelProps) {
  const [apiKey, setApiKey] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function run(fn: () => Promise<VoidResult>, onOk?: () => void) {
    setError(null);
    setBusy(true);
    try {
      const result = await fn();
      if (result.success) {
        onOk?.();
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSave(e: FormEvent) {
    e.preventDefault();
    void run(
      () => actions.save({ apiKey, webhookSecret }),
      () => {
        setApiKey("");
        setWebhookSecret("");
      },
    );
  }

  async function copyWebhookUrl() {
    if (!initial.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(initial.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silent fail — the URL remains selectable inline.
    }
  }

  return (
    <div className="card border border-base-300 bg-base-100">
      <div className="card-body gap-3">
        {initial.connected && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`badge ${initial.isActive ? "badge-success" : "badge-ghost"}`}>
              {initial.isActive ? "Active" : "Disabled"}
            </span>
            <span className="text-base-content/70">
              API key ••••{initial.apiKeyLast4} · webhook secret {initial.webhookSecretSet ? "set" : "missing"}
            </span>
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        {initial.webhookUrl ? (
          <div>
            <span className="font-medium text-sm">Webhook URL (paste into Givebutter)</span>
            <div className="mt-1 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded bg-base-200 p-2 font-mono text-xs">{initial.webhookUrl}</code>
              <Button variant="outline" size="sm" type="button" onClick={copyWebhookUrl}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">This org has no subdomain yet, so no webhook URL is available.</p>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          <Field htmlFor="gb-api-key" label="Givebutter API key">
            <Input id="gb-api-key" type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={initial.connected ? "Enter a new key to replace" : "Paste your Givebutter API key"} />
          </Field>
          <Field htmlFor="gb-webhook-secret" label="Webhook signing secret">
            <Input id="gb-webhook-secret" type="password" autoComplete="off" value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value)} placeholder={initial.connected ? "Enter a new secret to replace" : "Paste the secret from Givebutter"} />
          </Field>
          <div className="card-actions flex-wrap gap-2">
            <Button variant="primary" size="sm" type="submit" disabled={busy || !apiKey || !webhookSecret}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {initial.connected ? "Replace credentials" : "Connect Givebutter"}
            </Button>
            {initial.connected && (
              <>
                <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => run(() => actions.setActive(!initial.isActive))}>
                  {initial.isActive ? "Disable" : "Enable"}
                </Button>
                <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={() => { if (window.confirm("Disconnect Givebutter? The stored credentials will be deleted.")) void run(() => actions.disconnect()); }}>
                  Disconnect
                </Button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/givebutter-panel.test.tsx`
Expected: PASS (3 tests).

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.test.tsx"
git add "apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/givebutter-panel.test.tsx"
git commit -m "feat(platform): Givebutter integration panel (actions-as-props)"
```

### Task 3: Wire the Givebutter panel into the integrations page

Fetch the masked status server-side via the Task 1 action and pass the bound server actions to `GivebutterPanel`. No api-client, no tRPC.

**Files:**
- Modify: `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`

**Step 1:** Add the imports to `page.tsx`:

```tsx
import { GivebutterPanel } from "./givebutter-panel";
import {
  disconnectGivebutterAction,
  getGivebutterStatusAction,
  saveGivebutterAction,
  setGivebutterActiveAction,
} from "./givebutter-actions";
```

**Step 2:** In the page body (after `requireOrgAccess` resolves `org`), fetch status:

```tsx
  const givebutterStatus = await getGivebutterStatusAction(org.id);
```

**Step 3:** Add the panel card inside the `space-y-4` list (after the OAuth card):

```tsx
        <Card title="Givebutter (donations & dues)" className="shadow-sm">
          {"error" in givebutterStatus ? (
            <div className="alert alert-error" role="alert">
              <p>You do not have access to this organization.</p>
            </div>
          ) : (
            <GivebutterPanel
              initial={givebutterStatus}
              actions={{
                save: (input) => saveGivebutterAction(org.id, input),
                setActive: (isActive) => setGivebutterActiveAction(org.id, isActive),
                disconnect: () => disconnectGivebutterAction(org.id),
              }}
            />
          )}
        </Card>
```

**Step 4: Build to verify:** `pnpm --filter @playa-os/platform run build` — succeeds (no RSC boundary errors).

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations/page.tsx"
git add "apps/platform/src/app/orgs/[orgId]/integrations/page.tsx"
git commit -m "feat(platform): wire Givebutter panel into integrations page (server actions)"
```

### Task 4: Remove portal Givebutter surfaces + rewire portal page

**Files:**
- Delete: `apps/portal/src/app/admin/settings/integrations/givebutter-actions.ts`
- Delete: `apps/portal/src/app/admin/settings/integrations/givebutter-actions.test.ts`
- Delete: `apps/portal/src/app/admin/settings/integrations/givebutter-panel.tsx`
- Modify: `apps/portal/src/app/admin/settings/integrations/page.tsx`

**Step 1: Delete the portal Givebutter files**

```bash
git rm apps/portal/src/app/admin/settings/integrations/givebutter-actions.ts \
       apps/portal/src/app/admin/settings/integrations/givebutter-actions.test.ts \
       apps/portal/src/app/admin/settings/integrations/givebutter-panel.tsx
```

**Step 2: Rewire `page.tsx`**

- Remove the imports of `disconnectGivebutter`, `getGivebutterIntegration`, `saveGivebutterIntegration`, `setGivebutterActive` (lines 22-27) and `GivebutterPanel` (line 28).
- Remove the `const givebutterResult = await getGivebutterIntegration();` line.
- Remove the entire `<Card title="Givebutter (donations & dues)">…</Card>` block (page lines ~141-159).

**Step 3: Run portal tests + build to verify the removal is clean**

```bash
pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations
pnpm --filter @playa-os/portal run build
```
Expected: no references to the deleted modules; build succeeds.

**Step 4: Verify + commit**

```bash
npx biome check apps/portal/src/app/admin/settings/integrations/page.tsx
git add apps/portal/src/app/admin/settings/integrations/page.tsx
git commit -m "refactor(portal): remove Givebutter admin UI (moved to platform)"
```

---

## C2 — Outbound Webhooks

Port `webhooks/webhooks-actions.ts` (`list`/`create`/`update`/`rotateSecret`/`delete`/`listDeliveries`) to **platform server actions** (querying `db` from `@playa-os/db` directly) preserving secret-shown-once + https-only, add a platform Webhooks panel, then remove the portal `webhooks/` subtree.

### Task 5: Platform Webhooks data lib + server actions (`db`-direct)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-data.ts`
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-actions.test.ts`

`webhooks-data.ts` reads/writes `outbound_webhook_endpoints` + `outbound_webhook_deliveries` via `db` from `@playa-os/db` directly (never selects the `secret` column; generates the secret server-side). `webhooks-actions.ts` are `"use server"` actions that `requireOrgAccess` then delegate, returning the secret ONCE on create/rotate. No tRPC, no api-client. URL-validation / secret-generation / column logic are preserved verbatim from the portal action.

**Step 1: Write the failing test** — `webhooks-actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
const epFindMany = vi.fn();
const insertReturning = vi.fn();
const updateReturning = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  db: {
    query: {
      outboundWebhookEndpoints: { findMany: (...a: unknown[]) => epFindMany(...a) },
      outboundWebhookDeliveries: { findMany: vi.fn(() => Promise.resolve([])) },
    },
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: (...a: unknown[]) => insertReturning(...a) })) })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => ({ returning: (...a: unknown[]) => updateReturning(...a) })) })) })),
    delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve()) })),
  },
  outboundWebhookEndpoints: {},
  outboundWebhookDeliveries: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), desc: vi.fn(), eq: vi.fn() }));

import { createWebhookAction, listWebhooksAction } from "./webhooks-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
});

describe("listWebhooksAction", () => {
  it("lists endpoints and never exposes the secret column", async () => {
    epFindMany.mockResolvedValue([{ id: "e1", url: "https://x.test", eventFilters: [], isActive: true }]);
    const result = await listWebhooksAction(ORG);
    expect(result).toMatchObject({ success: true });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(epFindMany.mock.calls[0][0].columns.secret).toBeUndefined();
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(listWebhooksAction(ORG)).resolves.toEqual({ success: false, error: "not_authorized" });
  });
});

describe("createWebhookAction", () => {
  it("creates an https endpoint and returns the secret ONCE", async () => {
    insertReturning.mockResolvedValue([{ id: "e1", url: "https://x.test/hook", eventFilters: ["application.approved"], isActive: true }]);
    const result = await createWebhookAction(ORG, { url: "https://x.test/hook", eventFilters: ["application.approved", " application.approved "] });
    expect(result).toMatchObject({ success: true });
    if (result.success) expect(result.secret).toMatch(/^whsec_/);
  });

  it("rejects non-https URLs and does not write", async () => {
    const result = await createWebhookAction(ORG, { url: "http://x.test/hook", eventFilters: [] });
    expect(result).toMatchObject({ success: false });
    expect(insertReturning).not.toHaveBeenCalled();
  });
});
```

**Step 2: Run — confirm fail:** `pnpm --filter @playa-os/platform exec vitest run integrations/webhooks-actions`

**Step 3: Implement `webhooks-data.ts`:**

```ts
import "server-only";

import { randomBytes } from "node:crypto";

import { db, outboundWebhookDeliveries, outboundWebhookEndpoints } from "@playa-os/db";
import { and, desc, eq } from "drizzle-orm";

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

/** https-only; throws on a non-https / unparseable URL. */
export function validateWebhookUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Webhook URL must be https: ${rawUrl}`);
  }
  return trimmed;
}

export function normalizeEventFilters(filters: string[]): string[] {
  return Array.from(new Set(filters.map((f) => f.trim()).filter((f) => f.length > 0)));
}

const ENDPOINT_COLUMNS = {
  id: true,
  url: true,
  eventFilters: true,
  isActive: true,
  consecutiveFailures: true,
  createdAt: true,
  lastDeliveryAt: true,
} as const;

const ENDPOINT_RETURNING = {
  id: outboundWebhookEndpoints.id,
  url: outboundWebhookEndpoints.url,
  eventFilters: outboundWebhookEndpoints.eventFilters,
  isActive: outboundWebhookEndpoints.isActive,
  consecutiveFailures: outboundWebhookEndpoints.consecutiveFailures,
  createdAt: outboundWebhookEndpoints.createdAt,
  lastDeliveryAt: outboundWebhookEndpoints.lastDeliveryAt,
};

/** List endpoints (secret column is never selected). */
export async function listWebhooks(orgId: string) {
  return db.query.outboundWebhookEndpoints.findMany({
    columns: ENDPOINT_COLUMNS,
    where: eq(outboundWebhookEndpoints.orgId, orgId),
    orderBy: desc(outboundWebhookEndpoints.createdAt),
  });
}

/** Recent delivery attempts (newest first, capped at 50). */
export async function listDeliveries(orgId: string, endpointId: string) {
  return db.query.outboundWebhookDeliveries.findMany({
    columns: { id: true, eventType: true, status: true, attempts: true, lastError: true, createdAt: true, deliveredAt: true },
    where: and(eq(outboundWebhookDeliveries.endpointId, endpointId), eq(outboundWebhookDeliveries.orgId, orgId)),
    orderBy: desc(outboundWebhookDeliveries.createdAt),
    limit: 50,
  });
}

/** Create an endpoint; returns the inserted row + the signing secret (caller shows it once). */
export async function createWebhook(orgId: string, url: string, eventFilters: string[], isActive: boolean) {
  const secret = generateWebhookSecret();
  const [inserted] = await db
    .insert(outboundWebhookEndpoints)
    .values({ orgId, url, secret, eventFilters, isActive })
    .returning(ENDPOINT_RETURNING);
  if (!inserted) throw new Error("Failed to create webhook endpoint");
  return { endpoint: inserted, secret };
}

export async function updateWebhook(orgId: string, id: string, url: string, eventFilters: string[], isActive: boolean) {
  const [updated] = await db
    .update(outboundWebhookEndpoints)
    .set({ url, eventFilters, isActive, updatedAt: new Date().toISOString() })
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)))
    .returning(ENDPOINT_RETURNING);
  if (!updated) throw new Error("not_found");
  return updated;
}

export async function rotateWebhookSecret(orgId: string, id: string): Promise<string> {
  const secret = generateWebhookSecret();
  const [updated] = await db
    .update(outboundWebhookEndpoints)
    .set({ secret, updatedAt: new Date().toISOString() })
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)))
    .returning({ id: outboundWebhookEndpoints.id });
  if (!updated) throw new Error("not_found");
  return secret;
}

export async function deleteWebhook(orgId: string, id: string): Promise<void> {
  await db
    .delete(outboundWebhookEndpoints)
    .where(and(eq(outboundWebhookEndpoints.id, id), eq(outboundWebhookEndpoints.orgId, orgId)));
}
```

**Implement `webhooks-actions.ts`:**

```ts
"use server";

import { revalidatePath } from "next/cache";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  normalizeEventFilters,
  rotateWebhookSecret,
  updateWebhook,
  validateWebhookUrl,
} from "./webhooks-data";

export type ListResult<T> = { success: true; data: T } | { success: false; error: string };
export type CreateResult =
  | { success: true; endpoint: unknown; secret: string }
  | { success: false; error: string };
export type ActionResult = { success: true } | { success: false; error: string };

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function listWebhooksAction(orgId: string): Promise<ListResult<Awaited<ReturnType<typeof listWebhooks>>>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await listWebhooks(orgId) };
}

export async function listDeliveriesAction(
  orgId: string,
  endpointId: string,
): Promise<ListResult<Awaited<ReturnType<typeof listDeliveries>>>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await listDeliveries(orgId, endpointId) };
}

export async function createWebhookAction(
  orgId: string,
  input: { url: string; eventFilters: string[]; isActive?: boolean },
): Promise<CreateResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const url = validateWebhookUrl(input.url);
    const { endpoint, secret } = await createWebhook(
      orgId,
      url,
      normalizeEventFilters(input.eventFilters),
      input.isActive ?? true,
    );
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, endpoint, secret };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to create webhook" };
  }
}

export async function updateWebhookAction(
  orgId: string,
  input: { id: string; url: string; eventFilters: string[]; isActive: boolean },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    await updateWebhook(orgId, input.id, validateWebhookUrl(input.url), normalizeEventFilters(input.eventFilters), input.isActive);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to update webhook" };
  }
}

export async function rotateWebhookSecretAction(
  orgId: string,
  id: string,
): Promise<{ success: true; secret: string } | { success: false; error: string }> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const secret = await rotateWebhookSecret(orgId, id);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, secret };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to rotate secret" };
  }
}

export async function deleteWebhookAction(orgId: string, id: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  await deleteWebhook(orgId, id);
  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}
```

**Step 4: Run — confirm pass:** `pnpm --filter @playa-os/platform exec vitest run integrations/webhooks-actions`

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations"
pnpm --filter @playa-os/platform exec tsc
git add apps/platform/src/app/orgs/\[orgId\]/integrations/webhooks-data.ts apps/platform/src/app/orgs/\[orgId\]/integrations/webhooks-actions.ts apps/platform/src/app/orgs/\[orgId\]/integrations/webhooks-actions.test.ts
git commit -m "feat(platform): Webhooks data lib + server actions (db-direct, https-only, secret-once)"
```

### Task 6: Platform Webhooks panel (component-action props, secret-shown-once)

Port the portal `webhooks-table.tsx` + `create-webhook-form.tsx` + `webhook-deliveries.tsx` + `webhook-event-options.ts` into a single platform panel directory, preserving secret-shown-once.

**Files:**
- Copy + adapt: `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.tsx` (combines create form + table; surfaces newly-created/rotated secret in a one-time reveal block)
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/webhook-event-options.ts` (copy verbatim from the portal file)
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.test.tsx`

> Reference (read, then port): `apps/portal/src/app/admin/settings/integrations/webhooks/webhooks-table.tsx`, `create-webhook-form.tsx`, `webhook-deliveries.tsx`, `webhook-event-options.ts`. Replace the portal `useRouter().refresh()` with an `onChanged?: () => void` prop, and keep `@playaos/ui-kit` imports.

**Step 1: Write the failing test**

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WebhooksPanel } from "./webhooks-panel";

function makeActions(overrides: Record<string, unknown> = {}) {
  return {
    create: vi.fn().mockResolvedValue({ success: true, data: { endpoint: { id: "e1", url: "https://x.test/h", eventFilters: [], isActive: true, consecutiveFailures: 0, createdAt: null, lastDeliveryAt: null }, secret: "whsec_NEWLYCREATED" } }),
    update: vi.fn().mockResolvedValue({ success: true }),
    rotate: vi.fn().mockResolvedValue({ success: true, data: { secret: "whsec_ROTATED" } }),
    remove: vi.fn().mockResolvedValue({ success: true }),
    listDeliveries: vi.fn().mockResolvedValue({ success: true, data: [] }),
    ...overrides,
  };
}

describe("WebhooksPanel", () => {
  it("shows the signing secret exactly once after create", async () => {
    render(<WebhooksPanel actions={makeActions()} endpoints={[]} />);
    fireEvent.change(screen.getByLabelText(/endpoint url/i), { target: { value: "https://x.test/h" } });
    fireEvent.click(screen.getByRole("button", { name: /add endpoint/i }));
    await waitFor(() => expect(screen.getByText(/whsec_NEWLYCREATED/)).toBeInTheDocument());
    expect(screen.getByText(/shown once/i)).toBeInTheDocument();
  });

  it("surfaces a validation error for non-https URLs without calling create", async () => {
    const actions = makeActions({ create: vi.fn().mockResolvedValue({ success: false, error: "Webhook URL must be https" }) });
    render(<WebhooksPanel actions={actions} endpoints={[]} />);
    fireEvent.change(screen.getByLabelText(/endpoint url/i), { target: { value: "http://x.test/h" } });
    fireEvent.click(screen.getByRole("button", { name: /add endpoint/i }));
    await waitFor(() => expect(screen.getByText(/must be https/i)).toBeInTheDocument());
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/webhooks-panel.test.tsx`
Expected: FAIL — `Cannot find module './webhooks-panel'`.

**Step 3: Write minimal implementation**

Copy `webhook-event-options.ts` verbatim. Build `webhooks-panel.tsx` as a `"use client"` component: a create form (URL input with `aria-label="Endpoint URL"`, event-filter checkboxes from `WEBHOOK_EVENT_OPTIONS`, "Add endpoint" submit), an endpoints table (Rotate secret / Delete / expand-deliveries), and a one-time secret reveal block (`role="alert"`, text "Signing secret (shown once)") rendered whenever `create`/`rotate` returns a `secret`. Define a `WebhooksPanelActions` interface:

```tsx
export interface WebhooksPanelActions {
  create: (input: { url: string; eventFilters: string[]; isActive?: boolean }) => Promise<{ success: true; data: { endpoint: WebhookEndpoint; secret: string } } | { success: false; error: string }>;
  update: (input: { id: string; url: string; eventFilters: string[]; isActive: boolean }) => Promise<{ success: true } | { success: false; error: string }>;
  rotate: (id: string) => Promise<{ success: true; data: { secret: string } } | { success: false; error: string }>;
  remove: (id: string) => Promise<{ success: true } | { success: false; error: string }>;
  listDeliveries: (endpointId: string) => Promise<{ success: true; data: WebhookDelivery[] } | { success: false; error: string }>;
}
```

(Full component mirrors the three portal files; render the reveal block from local state set on a successful `create`/`rotate`.)

**Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/webhooks-panel.test.tsx`
Expected: PASS (2 tests).

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.test.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/webhook-event-options.ts"
git add "apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/webhooks-panel.test.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/webhook-event-options.ts"
git commit -m "feat(platform): outbound webhooks panel (secret shown once, https-only)"
```

### Task 7: Wire the Webhooks panel into the integrations page

Fetch endpoints server-side via the Task 5 `listWebhooksAction` and pass the bound server actions to `WebhooksPanel`. No api-client, no tRPC. Also show the per-org receiver URL note (`{slug}.playaos.app/api/webhooks/givebutter`) per the spec.

**Files:**
- Modify: `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`

**Step 1:** Add imports to `page.tsx`:

```tsx
import { WebhooksPanel } from "./webhooks-panel";
import {
  createWebhookAction,
  deleteWebhookAction,
  listDeliveriesAction,
  listWebhooksAction,
  rotateWebhookSecretAction,
  updateWebhookAction,
} from "./webhooks-actions";
```

**Step 2:** Fetch endpoints (after `requireOrgAccess` resolves `org`):

```tsx
  const webhooksResult = await listWebhooksAction(org.id);
```

**Step 3:** Add the card inside the `space-y-4` list:

```tsx
        <Card title="Outbound webhooks" className="shadow-sm">
          <WebhooksPanel
            endpoints={webhooksResult.success ? webhooksResult.data : []}
            actions={{
              create: (input) => createWebhookAction(org.id, input),
              update: (input) => updateWebhookAction(org.id, input),
              rotate: (id) => rotateWebhookSecretAction(org.id, id),
              remove: (id) => deleteWebhookAction(org.id, id),
              listDeliveries: (id) => listDeliveriesAction(org.id, id),
            }}
          />
        </Card>
```

**Step 4: Build to verify:** `pnpm --filter @playa-os/platform run build` — succeeds.

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations/page.tsx"
git add "apps/platform/src/app/orgs/[orgId]/integrations/page.tsx"
git commit -m "feat(platform): wire webhooks panel into integrations page (server actions)"
```

### Task 8: Remove portal webhooks subtree + rewire portal page nav

**Files:**
- Delete: `apps/portal/src/app/admin/settings/integrations/webhooks/` (entire directory: `page.tsx`, `webhooks-actions.ts`, `webhooks-actions.test.ts`, `webhooks-table.tsx`, `create-webhook-form.tsx`, `webhook-deliveries.tsx`, `webhook-event-options.ts`)
- Modify: `apps/portal/src/app/admin/settings/integrations/page.tsx`

**Step 1: Delete the subtree**

```bash
git rm -r apps/portal/src/app/admin/settings/integrations/webhooks
```

**Step 2: Rewire `page.tsx`**

Remove the "Outbound webhooks →" `<Link href="/admin/settings/integrations/webhooks">` (page lines ~165-167) from the footer link row. Leave the "Interview scheduling settings →" link.

**Step 3: Run portal tests + build**

```bash
pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations
pnpm --filter @playa-os/portal run build
```
Expected: no dangling references; build succeeds.

**Step 4: Verify + commit**

```bash
npx biome check apps/portal/src/app/admin/settings/integrations/page.tsx
git add apps/portal/src/app/admin/settings/integrations/page.tsx
git commit -m "refactor(portal): remove outbound webhooks admin UI (moved to platform)"
```

---

## C3 — Crowded (banking)

Port `crowded-actions.ts` (`connectExisting` / `submitBankingApplication` / `getStatus`) to **platform server actions** that query `db` from `@playa-os/db` and call the Crowded HTTP client from `@playa-os/portal-data/crowded` directly. Crowded has **no** portal admin panel yet (actions + tests only), so removal is actions-only.

### Task 9: Platform Crowded data lib + server actions (`db` + portal-data client)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/crowded-data.ts`
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/crowded-actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/crowded-actions.test.ts`

`crowded-data.ts` reads/writes the `organizations.crowded*` columns via `db` from `@playa-os/db` and calls the Crowded client from `@playa-os/portal-data/crowded/client`. `crowded-actions.ts` are `"use server"` actions that `requireOrgAccess` then delegate, returning a `Result` on Crowded API errors (mirrors the portal action; authz returns `not_authorized`). No tRPC, no api-client.

> Confirm `apps/platform` can import `@playa-os/portal-data/crowded/client` + `/errors` (workspace package). If `@playa-os/portal-data` is not in `apps/platform/package.json` deps, add it and `pnpm install`.

**Step 1: Write the failing test** — `crowded-actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
const orgFindFirst = vi.fn();
const updateWhere = vi.fn();
const getOrg = vi.fn();
const getChapter = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@playa-os/db", () => ({
  db: {
    query: { organizations: { findFirst: (...a: unknown[]) => orgFindFirst(...a) } },
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: (...a: unknown[]) => updateWhere(...a) })) })),
  },
  organizations: {},
}));
vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));
vi.mock("@playa-os/portal-data/crowded/client", () => ({ getCrowdedClient: () => ({ getOrg, getChapter }) }));
vi.mock("@playa-os/portal-data/crowded/errors", () => ({
  CrowdedApiError: class CrowdedApiError extends Error {
    status: number;
    constructor(m: string, status: number) {
      super(m);
      this.status = status;
    }
  },
}));

import { CrowdedApiError } from "@playa-os/portal-data/crowded/errors";

import { connectExistingCrowdedAction, getCrowdedStatusAction } from "./crowded-actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  updateWhere.mockResolvedValue(undefined);
  requirePlatformUser.mockResolvedValue({ id: "caller-supa" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "BRC", slug: "brc" });
});

describe("getCrowdedStatusAction", () => {
  it("returns the org's crowded fields", async () => {
    orgFindFirst.mockResolvedValue({ crowdedOrgId: "co1", crowdedChapterId: "cc1", financialProvider: "crowded", crowdedStatus: "active" });
    const result = await getCrowdedStatusAction(ORG);
    expect(result).toMatchObject({ success: true });
    if (result.success) expect(result.data.crowdedStatus).toBe("active");
  });

  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(getCrowdedStatusAction(ORG)).resolves.toEqual({ success: false, error: "not_authorized" });
  });
});

describe("connectExistingCrowdedAction", () => {
  it("links org + chapter when the chapter belongs to the org", async () => {
    getOrg.mockResolvedValue({ id: "co1" });
    getChapter.mockResolvedValue({ organizationId: "co1", status: "active" });
    const result = await connectExistingCrowdedAction(ORG, { crowdedOrgId: "co1", crowdedChapterId: "cc1" });
    expect(result).toEqual({ success: true });
    expect(updateWhere).toHaveBeenCalledTimes(1);
  });

  it("maps a 404 CrowdedApiError to a friendly not-found error", async () => {
    getOrg.mockRejectedValue(new CrowdedApiError("nope", 404));
    const result = await connectExistingCrowdedAction(ORG, { crowdedOrgId: "co1", crowdedChapterId: "cc1" });
    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/not found/i);
  });
});
```

**Step 2: Run — confirm fail:** `pnpm --filter @playa-os/platform exec vitest run integrations/crowded-actions`

**Step 3: Implement `crowded-data.ts`:**

```ts
import "server-only";

import { db, organizations } from "@playa-os/db";
import { getCrowdedClient } from "@playa-os/portal-data/crowded/client";
import { eq } from "drizzle-orm";

export interface CrowdedStatus {
  crowdedOrgId: string | null;
  crowdedChapterId: string | null;
  financialProvider: string | null;
  crowdedStatus: string | null;
}

export async function getCrowdedStatus(orgId: string): Promise<CrowdedStatus> {
  const org = await db.query.organizations.findFirst({
    columns: { crowdedOrgId: true, crowdedChapterId: true, financialProvider: true, crowdedStatus: true },
    where: eq(organizations.id, orgId),
  });
  return {
    crowdedOrgId: org?.crowdedOrgId ?? null,
    crowdedChapterId: org?.crowdedChapterId ?? null,
    financialProvider: org?.financialProvider ?? null,
    crowdedStatus: org?.crowdedStatus ?? null,
  };
}

/** Verifies the chapter belongs to the org via the Crowded client, then links the org row. */
export async function connectExistingCrowded(
  orgId: string,
  crowdedOrgId: string,
  crowdedChapterId: string,
): Promise<{ chapterMatchesOrg: boolean }> {
  const client = getCrowdedClient();
  const [crowdedOrg, crowdedChapter] = await Promise.all([client.getOrg(crowdedOrgId), client.getChapter(crowdedChapterId)]);
  if (crowdedChapter.organizationId !== crowdedOrg.id) return { chapterMatchesOrg: false };
  const status = crowdedChapter.status === "active" ? "active" : "pending_application";
  await db
    .update(organizations)
    .set({ crowdedOrgId, crowdedChapterId, financialProvider: "crowded", crowdedStatus: status })
    .where(eq(organizations.id, orgId));
  return { chapterMatchesOrg: true };
}

export interface BankingApplicationInput {
  legalName: string;
  ein: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  zip: string;
  officerFirstName: string;
  officerLastName: string;
  officerEmail: string;
  officerPhone: string;
  officerDob: string;
  officerAddressLine1: string;
  officerCity: string;
  officerState: string;
  officerZip: string;
}

export async function submitBankingApplication(
  orgId: string,
  input: BankingApplicationInput,
): Promise<{ crowdedOrgId: string; crowdedChapterId: string }> {
  const client = getCrowdedClient();
  const crowdedOrg = await client.createOrg({
    name: input.legalName,
    ein: input.ein,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2,
    city: input.city,
    state: input.state,
    zip: input.zip,
  });
  const crowdedChapter = await client.createChapter({
    organizationId: crowdedOrg.id,
    name: input.legalName,
    officerFirstName: input.officerFirstName,
    officerLastName: input.officerLastName,
    officerEmail: input.officerEmail,
    officerPhone: input.officerPhone,
    officerDob: input.officerDob,
    officerAddressLine1: input.officerAddressLine1,
    officerCity: input.officerCity,
    officerState: input.officerState,
    officerZip: input.officerZip,
  });
  await client.submitApplication(crowdedChapter.id);
  await db
    .update(organizations)
    .set({ crowdedOrgId: crowdedOrg.id, crowdedChapterId: crowdedChapter.id, financialProvider: "crowded", crowdedStatus: "pending_application" })
    .where(eq(organizations.id, orgId));
  return { crowdedOrgId: crowdedOrg.id, crowdedChapterId: crowdedChapter.id };
}
```

**Implement `crowded-actions.ts`:**

```ts
"use server";

import { revalidatePath } from "next/cache";

import { CrowdedApiError } from "@playa-os/portal-data/crowded/errors";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  type BankingApplicationInput,
  type CrowdedStatus,
  connectExistingCrowded,
  getCrowdedStatus,
  submitBankingApplication,
} from "./crowded-data";

export type Result<T> = { success: true; data: T } | { success: false; error: string };
export type ActionResult = { success: true } | { success: false; error: string };

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function getCrowdedStatusAction(orgId: string): Promise<Result<CrowdedStatus>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await getCrowdedStatus(orgId) };
}

export async function connectExistingCrowdedAction(
  orgId: string,
  input: { crowdedOrgId: string; crowdedChapterId: string },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const { chapterMatchesOrg } = await connectExistingCrowded(orgId, input.crowdedOrgId, input.crowdedChapterId);
    if (!chapterMatchesOrg) {
      return { success: false, error: "Chapter does not belong to the specified organization." };
    }
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch (err) {
    if (err instanceof CrowdedApiError && (err.status === 404 || err.status === 403)) {
      return { success: false, error: "Crowded account not found or not accessible with your API key." };
    }
    return { success: false, error: "Failed to connect Crowded account. Please try again." };
  }
}

export async function submitCrowdedApplicationAction(
  orgId: string,
  input: BankingApplicationInput,
): Promise<Result<{ crowdedOrgId: string; crowdedChapterId: string }>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const data = await submitBankingApplication(orgId, input);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, data };
  } catch (err) {
    const message = err instanceof CrowdedApiError ? `Crowded error: ${err.message}` : "Application submission failed. Please try again.";
    return { success: false, error: message };
  }
}
```

**Step 4: Run — confirm pass:** `pnpm --filter @playa-os/platform exec vitest run integrations/crowded-actions`

**Step 5: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations"
pnpm --filter @playa-os/platform exec tsc
git add apps/platform/src/app/orgs/\[orgId\]/integrations/crowded-data.ts apps/platform/src/app/orgs/\[orgId\]/integrations/crowded-actions.ts apps/platform/src/app/orgs/\[orgId\]/integrations/crowded-actions.test.ts apps/platform/package.json
git commit -m "feat(platform): Crowded data lib + server actions (db + portal-data client)"
```

### Task 10: Platform Crowded panel; wire into the page; remove portal crowded actions

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/crowded-panel.tsx`
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/crowded-panel.test.tsx`
- Modify: `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`
- Delete: `apps/portal/src/app/admin/settings/integrations/crowded-actions.ts`
- Delete: `apps/portal/src/app/admin/settings/integrations/__tests__/crowded-actions.test.ts`

> The server actions (`getCrowdedStatusAction` / `connectExistingCrowdedAction` / `submitCrowdedApplicationAction`) already exist from Task 9 — this task only adds the panel + wires it. No api-client, no tRPC.

**Step 1: Write the failing test** (`crowded-panel.test.tsx`)

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CrowdedPanel } from "./crowded-panel";

function makeActions() {
  return {
    connectExisting: vi.fn().mockResolvedValue({ success: true }),
    submitBankingApplication: vi.fn().mockResolvedValue({ success: true, data: { crowdedOrgId: "co1", crowdedChapterId: "cc1" } }),
  };
}

describe("CrowdedPanel", () => {
  it("shows the current crowded status", () => {
    render(<CrowdedPanel actions={makeActions()} initial={{ crowdedOrgId: "co1", crowdedChapterId: "cc1", financialProvider: "crowded", crowdedStatus: "active" }} />);
    expect(screen.getByText(/active/i)).toBeInTheDocument();
  });

  it("calls connectExisting with the entered ids", async () => {
    const actions = makeActions();
    render(<CrowdedPanel actions={actions} initial={{ crowdedOrgId: null, crowdedChapterId: null, financialProvider: null, crowdedStatus: null }} />);
    fireEvent.change(screen.getByLabelText(/crowded organization id/i), { target: { value: "co1" } });
    fireEvent.change(screen.getByLabelText(/crowded chapter id/i), { target: { value: "cc1" } });
    fireEvent.click(screen.getByRole("button", { name: /connect existing/i }));
    await waitFor(() => expect(actions.connectExisting).toHaveBeenCalledWith({ crowdedOrgId: "co1", crowdedChapterId: "cc1" }));
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/crowded-panel.test.tsx`
Expected: FAIL — `Cannot find module './crowded-panel'`.

**Step 3: Write minimal implementation**

- `crowded-panel.tsx` (`"use client"`): a status badge from `initial.crowdedStatus`, a "Connect existing" form (`Crowded organization ID` + `Crowded chapter ID` inputs, `Connect existing` submit calling `actions.connectExisting`), and a banking-application form (the `BankingApplicationInput` fields) calling `actions.submitBankingApplication`. `CrowdedPanelActions` interface with both methods returning `Result`/`ActionResult`. `onChanged?` prop for refresh.
- `page.tsx`: fetch `const crowdedResult = await getCrowdedStatusAction(org.id);` and render `<Card title="Crowded (banking)"><CrowdedPanel actions={{ connectExisting: (i) => connectExistingCrowdedAction(org.id, i), submitBankingApplication: (i) => submitCrowdedApplicationAction(org.id, i) }} initial={crowdedResult.success ? crowdedResult.data : emptyStatus} /></Card>` (import the actions from `./crowded-actions`, Task 9).

**Step 4: Run tests + build**

```bash
pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/integrations/crowded-panel.test.tsx
pnpm --filter @playa-os/platform run build
```
Expected: tests PASS; build succeeds.

**Step 5: Remove portal crowded actions + tests**

```bash
git rm apps/portal/src/app/admin/settings/integrations/crowded-actions.ts \
       apps/portal/src/app/admin/settings/integrations/__tests__/crowded-actions.test.ts
pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations
pnpm --filter @playa-os/portal run build
```
Expected: no references remain (crowded had no portal panel/page import); portal build succeeds.

**Step 6: Verify + commit**

```bash
npx biome check "apps/platform/src/app/orgs/[orgId]/integrations"
git add "apps/platform/src/app/orgs/[orgId]/integrations" apps/portal/src/app/admin/settings/integrations
git commit -m "feat(platform): Crowded banking panel (server actions); remove portal crowded actions"
```

---

## C4 — OAuth dedupe (remove portal OAuth surface; platform already owns it)

The platform integrations page already renders an OAuth-clients table + provision flow. Remove the duplicate portal OAuth surfaces. No new API procedures are needed (platform OAuth provisioning runs through `auth-admin-client`, unchanged).

### Task 11: Remove portal OAuth-clients surfaces + rewire portal page

**Files:**
- Delete: `apps/portal/src/app/admin/settings/integrations/oauth-clients-actions.ts`
- Delete: `apps/portal/src/app/admin/settings/integrations/oauth-clients-actions.test.ts`
- Delete: `apps/portal/src/app/admin/settings/integrations/oauth-clients-table.tsx`
- Delete: `apps/portal/src/app/admin/settings/integrations/create-client-form.tsx`
- Modify: `apps/portal/src/app/admin/settings/integrations/page.tsx`

> Before deleting `create-client-form.tsx`, confirm it is imported only by this `page.tsx` (it is — it is the OAuth registration form). If any other route imports it, do not delete it; only remove the import from this page.

**Step 1: Confirm no external importers**

Run: `grep -rln "oauth-clients-actions\|oauth-clients-table\|create-client-form" apps/portal/src`
Expected: only `apps/portal/src/app/admin/settings/integrations/page.tsx` (plus the files being deleted).

**Step 2: Delete the portal OAuth files**

```bash
git rm apps/portal/src/app/admin/settings/integrations/oauth-clients-actions.ts \
       apps/portal/src/app/admin/settings/integrations/oauth-clients-actions.test.ts \
       apps/portal/src/app/admin/settings/integrations/oauth-clients-table.tsx \
       apps/portal/src/app/admin/settings/integrations/create-client-form.tsx
```

**Step 3: Rewire `page.tsx`**

- Remove imports: `createOAuthClient, listOAuthClients, revokeOAuthClient` (line 30), `OAuthClientsTable` (line 31), `CreateClientForm` (line 21).
- Remove `const oauthClientsResult = await listOAuthClients();` (line 63).
- Remove the entire `<Card title="OAuth Clients (third-party camp sites)">…</Card>` block (page lines ~113-131).

**Step 4: Run portal tests + build**

```bash
pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations
pnpm --filter @playa-os/portal run build
```
Expected: no dangling references; build succeeds.

**Step 5: Verify + commit**

```bash
npx biome check apps/portal/src/app/admin/settings/integrations/page.tsx
git add apps/portal/src/app/admin/settings/integrations/page.tsx
git commit -m "refactor(portal): remove duplicate OAuth-clients admin UI (platform owns OAuth)"
```

### Task 12: Final full-repo verification

**Step 1: Run the complete verification gate**

```bash
npx biome check
pnpm --filter @playa-os/platform exec vitest run
pnpm --filter @playa-os/portal exec vitest run
pnpm --filter @playa-os/platform run build
pnpm --filter @playa-os/portal run build
```
Expected: biome 0 errors; all test suites pass (the pre-existing DB-integration + EMAIL_FROM-sensitive failures noted in CLAUDE.md are the only acceptable failures); both app builds succeed.

**Step 2: Confirm the spec's "Unchanged" surfaces were not touched**

Run: `git diff --name-only main... -- 'apps/portal/src/app/api/webhooks/**' 'services/**/processGivebutter*' 'supabase/migrations/**'`
Expected: empty — the receiver, `processGivebutter*`, delivery internals, and schema are untouched.

**Step 3: Commit any final lint fixes**

```bash
git add -A
git commit -m "chore: full-repo verification for org-integrations platform migration"
```

---

## Notes / open questions for the executor

- **`requireOrgAccess` ownership:** this slice reuses `requireOrgAccess` from `apps/platform/src/lib/platform-auth.ts`, **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1). If that slice has not landed, implement its Task 1 first (or copy it verbatim). Do NOT create a `services/api` authz helper or a tRPC procedure for the platform path.
- **No api-client / tRPC transport:** every action queries `db` from `@playa-os/db` directly (and reuses `@playa-os/db` / `@playa-os/portal-data` helpers). Do not add `PlayaOSClient` methods or a `@trpc/client` proxy for the platform path. The existing `services/api` `integrations` tRPC procedures remain for the portal/MCP runtime only.
