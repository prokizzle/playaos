# Developer / API keys at the platform level — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Move scoped API-key (MCP/REST) management from the portal `/admin/settings/developer` to the platform console `/orgs/[orgId]/developer`, implemented as **platform server actions** that reuse the existing `@playa-os/db` helpers (`createApiKey` / `listApiKeys` / `revokeApiKey`) directly, and remove the now-dead portal developer surface.

**Architecture:** This slice follows the **canonical platform pattern** (confirmed against `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts` + `apps/platform/src/lib/platform-auth.ts`): **no tRPC, no REST api-client, no `appRouter` import**. The platform `/orgs/[orgId]/developer` page is a `"use server"` actions file (mirroring `orgs/[orgId]/integrations/actions.ts`) that reuses the `@playa-os/db` key helpers directly and gates every action with `requireOrgAccess(orgId, user.id)` — the shared helper **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1; owner OR super_admin of the target org). The actions are passed via the actions-as-props pattern to a `"use client"` `api-keys-panel.tsx` (table + create form + raw-key-shown-once copy + link to OAuth clients). Finally, the portal developer route and its settings-hub "Developer" card are deleted. (The existing `services/api` MCP/REST `validateApiKey` verification path is unchanged; this slice does NOT add a tRPC router.)

**Tech Stack:** Drizzle ORM, `@playa-os/db` (`createApiKey` / `listApiKeys` / `revokeApiKey` / `API_KEY_SCOPES` / `getOrgConfig`), Next.js App Router (`"use server"` actions + `"use client"` components), `@playaos/ui-kit` (`Button`, `Card`, `PageHeader`), Vitest, Biome.

**Key facts established from reading the code (do not re-derive):**
- The API service (`@playa-os/api`) has **no package `exports` field** and the platform does **not** depend on it; you cannot import `appRouter` into the platform — and you should NOT add a tRPC router for this slice. The platform UI reuses the **db helpers directly inside `"use server"` actions** (the established `orgs/[orgId]/integrations/actions.ts` pattern), gated by `requireOrgAccess`.
- `requireOrgAccess(orgId, userId)` is defined in the org-admins plan (`apps/platform/src/lib/platform-auth.ts`). Reuse it; do not redefine it or add a db-layer authz helper.
- The portal actions used `requireOrgContext()` (portal session) and `ctx.userId`. On the platform, the caller is a Supabase user (`PlatformUser.id`) and the org is an **explicit input**, not the session org.
- `apiKeys` schema, `validateApiKey` (the REST/MCP verification path), and the `@playa-os/db` helpers are **unchanged**.
- `getOrgConfig(orgId)` lives in `packages/db/src/queries/org.ts` and returns `{ slug, customDomain, ... } | null`; it is re-exported from `@playa-os/db`.
- The platform integrations page (`apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`) loads the org via `requireOrgAccess(orgId, user.id)` and links via `<Link href={`/orgs/${org.id}/...`}>`. Mirror this for org-not-found handling and the OAuth-clients link.

---

## Task 1: Reuse `requireOrgAccess` (no work in this slice)

Every action authorizes as **owner OR super_admin of the target org** via `requireOrgAccess(orgId, user.id)` from `apps/platform/src/lib/platform-auth.ts`, **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1).

- [ ] Confirm `requireOrgAccess` exists in `apps/platform/src/lib/platform-auth.ts`. If the org-admins slice has not landed, implement its Task 1 first (or copy it verbatim). Do NOT add a `@playa-os/db` authz helper or an `apiKeys` tRPC router for the platform path.

Usage in every action below:

```ts
const user = await requirePlatformUser();
const org = await requireOrgAccess(orgId, user.id);
if (!org) return { success: false, error: "not_authorized" };
```

---

## Task 2: Platform `/orgs/[orgId]/developer` server actions

A `"use server"` actions file mirroring `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts`. Reuses the `@playa-os/db` key helpers (`createApiKey` / `listApiKeys` / `revokeApiKey`) directly + `requireOrgAccess` for authz, keyed by the explicit `orgId` route param and the Supabase platform user. Ports the portal `actions.test.ts` assertions, adapted to the platform auth + explicit-orgId model. `createApiKeyAction` returns the raw key once; both mutations `revalidatePath` the developer route. No tRPC, no api-client.

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/developer/actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/developer/actions.test.ts`

**Step 1: Write the failing test**

Create `apps/platform/src/app/orgs/[orgId]/developer/actions.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() => vi.fn());
const mockRequireOrgAccess = vi.hoisted(() => vi.fn());
const mockCreateApiKey = vi.hoisted(() => vi.fn());
const mockRevokeApiKey = vi.hoisted(() => vi.fn());
const mockListApiKeys = vi.hoisted(() => vi.fn());
const mockGetOrgConfig = vi.hoisted(() => vi.fn());
const mockRevalidatePath = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: mockGetPlatformUser,
  requirePlatformUser: mockGetPlatformUser,
  requireOrgAccess: (...args: unknown[]) => mockRequireOrgAccess(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    createApiKey: (...args: unknown[]) => mockCreateApiKey(...args),
    revokeApiKey: (...args: unknown[]) => mockRevokeApiKey(...args),
    listApiKeys: (...args: unknown[]) => mockListApiKeys(...args),
    getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
  };
});

vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));

import { createApiKeyAction, loadDeveloperPageData, revokeApiKeyAction } from "./actions";

const ORG_ID = "00000000-0000-4000-8000-000000000010";
const USER = { id: "00000000-0000-4000-8000-000000000020", email: "owner@example.com" };

describe("createApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockCreateApiKey.mockResolvedValue({ rawKey: "pk_live_abc123", id: "key-uuid" });
  });

  it("creates a key for a super_admin and returns the raw key once", async () => {
    const result = await createApiKeyAction({
      orgId: ORG_ID,
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      expiresAt: null,
    });

    expect(result.success).toBe(true);
    expect(result.rawKey).toBe("pk_live_abc123");
    expect(result.id).toBe("key-uuid");
    expect(mockRequireOrgAccess).toHaveBeenCalledWith(ORG_ID, USER.id);
    expect(mockCreateApiKey).toHaveBeenCalledWith({
      orgId: ORG_ID,
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      createdByUserId: USER.id,
      expiresAt: null,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/orgs/${ORG_ID}/developer`);
  });

  it("rejects unauthenticated callers", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects callers who are not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(result.error).toContain("not_authorized");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects empty name", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "   ", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects when no scopes selected", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: [], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects unknown scopes", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["bogus:scope"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects past expiration date", async () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: past });
    expect(result.success).toBe(false);
    expect(result.error).toContain("future");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("accepts a future expiration and forwards it as a Date", async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString();
    await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: future });
    expect(mockCreateApiKey).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: expect.any(Date) }));
    const arg = mockCreateApiKey.mock.calls[0]?.[0] as { expiresAt: Date };
    expect(arg.expiresAt.toISOString()).toBe(future);
  });
});

describe("revokeApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockRevokeApiKey.mockResolvedValue(undefined);
  });

  it("revokes a key for a super_admin", async () => {
    const keyId = "00000000-0000-4000-8000-000000000099";
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId });
    expect(result.success).toBe(true);
    expect(mockRequireOrgAccess).toHaveBeenCalledWith(ORG_ID, USER.id);
    expect(mockRevokeApiKey).toHaveBeenCalledWith(ORG_ID, keyId);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/orgs/${ORG_ID}/developer`);
  });

  it("rejects callers who are not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId: "00000000-0000-4000-8000-000000000099" });
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("rejects a malformed key id", async () => {
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId: "not-a-uuid" });
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });
});

describe("loadDeveloperPageData", () => {
  const ORIGINAL_BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockListApiKeys.mockResolvedValue([]);
    mockGetOrgConfig.mockResolvedValue({ id: ORG_ID, slug: "test-camp", customDomain: null });
    delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  afterEach(() => {
    if (ORIGINAL_BASE_DOMAIN !== undefined) process.env.NEXT_PUBLIC_BASE_DOMAIN = ORIGINAL_BASE_DOMAIN;
    else delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  it("returns null when the caller is not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data).toBeNull();
    expect(mockListApiKeys).not.toHaveBeenCalled();
  });

  it("returns empty key list and default mcpUrl when no customDomain", async () => {
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.keys).toEqual([]);
    expect(data?.mcpUrl).toBe("https://test-camp.playaos.app");
    expect(data?.availableScopes).toContain("members:read");
  });

  it("uses NEXT_PUBLIC_BASE_DOMAIN when set", async () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.test";
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("https://test-camp.playaos.test");
  });

  it("prefers customDomain over slug-based URL", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "camp.example.com" });
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("https://camp.example.com");
  });

  it("uses http:// scheme for localhost / local.* hosts", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "localhost:3000" });
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("http://localhost:3000");
  });

  it("serializes key timestamps as nullable ISO strings", async () => {
    const createdAt = "2026-04-01T12:00:00.000Z";
    mockListApiKeys.mockResolvedValueOnce([
      { id: "k1", name: "Test", scopes: ["members:read"], lastUsedAt: null, expiresAt: null, createdAt },
    ]);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.keys).toEqual([
      { id: "k1", name: "Test", scopes: ["members:read"], lastUsedAt: null, expiresAt: null, createdAt },
    ]);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/developer/actions.test.ts`
Expected: FAIL — `./actions` module does not exist.

**Step 3: Write minimal implementation**

Create `apps/platform/src/app/orgs/[orgId]/developer/actions.ts`:

```ts
"use server";

/**
 * Server actions for the platform Developer page (API key management).
 *
 * Ported from apps/portal/src/app/admin/settings/developer/actions.ts. Differences:
 *   - The org is an explicit argument (the route param), not the session org.
 *   - The caller is a Supabase platform user; authz uses requireOrgAccess
 *     (the shared owner/super_admin-of-org gate from the org-admins plan).
 *
 * createApiKeyAction is the only path that ever returns a raw key — once,
 * immediately after creation. The verification path (validateApiKey) is unchanged.
 * No tRPC, no api-client — these reuse the @playa-os/db key helpers directly.
 */

import { revalidatePath } from "next/cache";

import {
  API_KEY_SCOPES,
  type ApiKeyScope,
  createApiKey,
  getOrgConfig,
  listApiKeys,
  revokeApiKey,
} from "@playa-os/db";
import { z } from "zod";

import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

const createSchema = z.object({
  orgId: z.string().uuid(),
  name: z.string().trim().min(1, "Name is required").max(100, "Name must be 100 characters or fewer"),
  scopes: z
    .array(z.enum(API_KEY_SCOPES))
    .min(1, "Select at least one scope")
    .max(API_KEY_SCOPES.length, "Too many scopes"),
  expiresAt: z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v))
    .refine((v) => v === null || !Number.isNaN(Date.parse(v)), "Expiration must be a valid date"),
});

const revokeSchema = z.object({
  orgId: z.string().uuid(),
  keyId: z.string().uuid("Invalid key id"),
});

export interface CreateApiKeyResult {
  success: boolean;
  rawKey?: string;
  id?: string;
  error?: string;
}

export interface RevokeApiKeyResult {
  success: boolean;
  error?: string;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string | null;
}

export interface DeveloperPageData {
  keys: ApiKeyRow[];
  mcpUrl: string;
  availableScopes: readonly string[];
}

/** Resolve the platform user and verify owner/super_admin of the target org. Returns the user id. */
async function authorize(orgId: string): Promise<string> {
  const user = await getPlatformUser();
  if (!user) throw new Error("Not authenticated");
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) throw new Error("not_authorized");
  return user.id;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export async function createApiKeyAction(input: {
  orgId: string;
  name: string;
  scopes: string[];
  expiresAt: string | null;
}): Promise<CreateApiKeyResult> {
  try {
    const userId = await authorize(input.orgId);
    const parsed = createSchema.parse(input);

    const expiresAtDate = parsed.expiresAt ? new Date(parsed.expiresAt) : null;
    if (expiresAtDate && expiresAtDate.getTime() <= Date.now()) {
      throw new Error("Expiration must be in the future");
    }

    const created = await createApiKey({
      orgId: parsed.orgId,
      name: parsed.name,
      scopes: parsed.scopes as ApiKeyScope[],
      createdByUserId: userId,
      expiresAt: expiresAtDate,
    });

    revalidatePath(`/orgs/${parsed.orgId}/developer`);
    return { success: true, rawKey: created.rawKey, id: created.id };
  } catch (err) {
    return { success: false, error: errorMessage(err) };
  }
}

export async function revokeApiKeyAction(input: { orgId: string; keyId: string }): Promise<RevokeApiKeyResult> {
  try {
    await authorize(input.orgId);
    const parsed = revokeSchema.parse(input);
    await revokeApiKey(parsed.orgId, parsed.keyId);
    revalidatePath(`/orgs/${parsed.orgId}/developer`);
    return { success: true };
  } catch (err) {
    return { success: false, error: errorMessage(err) };
  }
}

/**
 * Load everything the Developer page needs in one round-trip, behind a
 * "use server" boundary (importing @playa-os/db query helpers directly into a
 * Server Component pulls the `postgres` driver into the RSC graph). Returns
 * `null` when the caller is not a super_admin of the org (the page renders a
 * not-found / forbidden state).
 */
export async function loadDeveloperPageData(orgId: string): Promise<DeveloperPageData | null> {
  try {
    await authorize(orgId);
  } catch {
    return null;
  }

  const [keys, org] = await Promise.all([listApiKeys(orgId), getOrgConfig(orgId)]);

  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const host = org?.customDomain ?? `${org?.slug ?? "your-camp"}.${baseDomain}`;
  const mcpUrl = host.startsWith("localhost") || host.includes("local.") ? `http://${host}` : `https://${host}`;

  return {
    keys: keys.map((k) => ({
      id: k.id,
      name: k.name,
      scopes: (k.scopes ?? []) as string[],
      lastUsedAt: k.lastUsedAt ?? null,
      expiresAt: k.expiresAt ?? null,
      createdAt: k.createdAt ?? null,
    })),
    mcpUrl,
    availableScopes: API_KEY_SCOPES,
  };
}
```

> **Confirm before running:** the platform `tsconfig.json` maps `@/*` → `./src/*` (verified). `@playa-os/db` is already a platform dependency (used by `integrations/actions.ts`). No new deps needed for this task.

**Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run src/app/orgs/[orgId]/developer/actions.test.ts`
Expected: PASS (all create/revoke/load cases).

**Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/developer/actions.ts" "apps/platform/src/app/orgs/[orgId]/developer/actions.test.ts"
git commit -m "feat(platform): developer API-key server actions"
```

---

## Task 3: Platform `api-keys-panel.tsx` client component (actions-as-props)

Port the portal `api-keys-panel.tsx` (table + create form + raw-key-shown-once reveal with copy-to-clipboard). Adapt the actions interface so `createKey`/`revokeKey` carry the explicit `orgId`. Add a "View OAuth clients" link. Component-action prop pattern so it unit-tests with `vi.fn()` actions.

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.tsx`
- Test: `apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.test.tsx`

**Step 1: Write the failing test**

Create `apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

import { ApiKeysPanel } from "./api-keys-panel";

const ORG_ID = "00000000-0000-4000-8000-000000000010";

function setup(overrides?: { keys?: Parameters<typeof ApiKeysPanel>[0]["keys"] }) {
  const createKey = vi.fn().mockResolvedValue({ success: true, rawKey: "pk_live_secret123", id: "k1" });
  const revokeKey = vi.fn().mockResolvedValue({ success: true });
  render(
    <ApiKeysPanel
      orgId={ORG_ID}
      oauthClientsHref={`/orgs/${ORG_ID}/integrations`}
      keys={overrides?.keys ?? []}
      mcpUrl="https://test-camp.playaos.app"
      availableScopes={["members:read", "applications:read"]}
      actions={{ createKey, revokeKey }}
    />,
  );
  return { createKey, revokeKey };
}

describe("ApiKeysPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a key with the org id and reveals the raw key once", async () => {
    const { createKey } = setup();

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Claude Desktop" } });
    fireEvent.click(screen.getByLabelText("members:read"));
    fireEvent.click(screen.getByRole("button", { name: /create key/i }));

    await waitFor(() => expect(createKey).toHaveBeenCalled());
    expect(createKey).toHaveBeenCalledWith({
      orgId: ORG_ID,
      name: "Claude Desktop",
      scopes: ["members:read"],
      expiresAt: null,
    });
    expect(await screen.findByText(/it will not be shown again/i)).toBeInTheDocument();
  });

  it("renders existing keys in the table", () => {
    setup({
      keys: [
        {
          id: "k1",
          name: "Existing",
          scopes: ["members:read"],
          lastUsedAt: null,
          expiresAt: null,
          createdAt: "2026-04-01T12:00:00.000Z",
        },
      ],
    });
    expect(screen.getByText("Existing")).toBeInTheDocument();
  });

  it("links to the OAuth clients page", () => {
    setup();
    const link = screen.getByRole("link", { name: /oauth clients/i });
    expect(link).toHaveAttribute("href", `/orgs/${ORG_ID}/integrations`);
  });

  it("revokes a key with the org id after confirmation", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { revokeKey } = setup({
      keys: [
        {
          id: "k1",
          name: "Existing",
          scopes: ["members:read"],
          lastUsedAt: null,
          expiresAt: null,
          createdAt: null,
        },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: /revoke key existing/i }));
    await waitFor(() => expect(revokeKey).toHaveBeenCalledWith({ orgId: ORG_ID, keyId: "k1" }));
    confirmSpy.mockRestore();
  });
});
```

> **Confirm the test runner can render JSX:** the platform vitest config (`apps/platform/vitest.config.ts`) must use the `jsdom` environment. Run `grep -n "environment\|jsdom\|setupFiles" apps/platform/vitest.config.ts`. If it is `node` (no existing component tests in platform), add `// @vitest-environment jsdom` as the first line of this test file. Also confirm `@testing-library/react` + `@testing-library/jest-dom` are available to the platform (check `apps/platform/package.json` and the vitest setup file). If `toBeInTheDocument` is unavailable, either import `@testing-library/jest-dom` at the top of the test or assert with `expect(el).toBeTruthy()` instead. Resolve this before Step 2 so the failure in Step 2 is "module not found", not "environment".

**Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/developer/api-keys-panel.test.tsx"`
Expected: FAIL — `./api-keys-panel` module does not exist.

**Step 3: Write minimal implementation**

Create `apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.tsx`. Port the portal panel verbatim with these changes: (1) add `orgId` + `oauthClientsHref` props; (2) the actions carry `orgId`; (3) add a Link to OAuth clients; (4) import the row/result types from `./actions` instead of redefining them.

```tsx
"use client";

import { useState, useTransition } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Check, Copy, Eye, EyeOff, KeyRound, Trash2 } from "lucide-react";

import type { ApiKeyRow, CreateApiKeyResult, RevokeApiKeyResult } from "./actions";

interface ApiKeysPanelActions {
  createKey: (input: {
    orgId: string;
    name: string;
    scopes: string[];
    expiresAt: string | null;
  }) => Promise<CreateApiKeyResult>;
  revokeKey: (input: { orgId: string; keyId: string }) => Promise<RevokeApiKeyResult>;
}

interface ApiKeysPanelProps {
  orgId: string;
  oauthClientsHref: string;
  keys: ApiKeyRow[];
  mcpUrl: string;
  /** Scope strings passed from the server (not imported from @playa-os/db — that pulls `postgres` into the client bundle). */
  availableScopes: readonly string[];
  actions: ApiKeysPanelActions;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ApiKeysPanel({ orgId, oauthClientsHref, keys, mcpUrl, availableScopes, actions }: ApiKeysPanelProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [createError, setCreateError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState("");
  const [newKey, setNewKey] = useState<{ rawKey: string; name: string } | null>(null);
  const [showNewKey, setShowNewKey] = useState(false);
  const [copied, setCopied] = useState<"key" | "config" | null>(null);

  const handleCreate = () => {
    setCreateError(null);
    const expiresAtIso = expiresAt ? new Date(expiresAt).toISOString() : null;
    startTransition(async () => {
      const result = await actions.createKey({ orgId, name: name.trim(), scopes: selectedScopes, expiresAt: expiresAtIso });
      if (result.success && result.rawKey) {
        setNewKey({ rawKey: result.rawKey, name: name.trim() });
        setShowNewKey(false);
        setName("");
        setSelectedScopes([]);
        setExpiresAt("");
        router.refresh();
      } else {
        setCreateError(result.error ?? "Failed to create key");
      }
    });
  };

  const handleRevoke = (keyId: string, keyName: string) => {
    if (!confirm(`Revoke API key "${keyName}"? This cannot be undone.`)) return;
    startTransition(async () => {
      const result = await actions.revokeKey({ orgId, keyId });
      if (result.success) router.refresh();
      else alert(result.error ?? "Failed to revoke key");
    });
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  };

  const copyToClipboard = async (text: string, kind: "key" | "config") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch (_err) {
      setCreateError("Couldn't copy to clipboard. Select the text and copy manually.");
    }
  };

  const mcpConfigSnippet = newKey
    ? JSON.stringify(
        {
          mcpServers: {
            playaos: {
              command: "npx",
              args: ["@playaos/mcp"],
              env: { PLAYAOS_API_KEY: newKey.rawKey, PLAYAOS_API_URL: mcpUrl },
            },
          },
        },
        null,
        2,
      )
    : null;

  return (
    <div className="space-y-6">
      {newKey && mcpConfigSnippet && (
        <div className="card border-2 border-success bg-success/5">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              Key created: {newKey.name}
            </h2>
            <div role="alert" className="alert alert-warning text-sm">
              <span>
                <strong>Copy this key now.</strong> It will not be shown again.
              </span>
            </div>

            <div className="mt-2">
              <div className="font-medium text-sm">Raw key</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-sm">
                  {showNewKey ? newKey.rawKey : "•".repeat(56)}
                </code>
                <Button variant="ghost" size="sm" onClick={() => setShowNewKey((v) => !v)} aria-label={showNewKey ? "Hide key" : "Show key"}>
                  {showNewKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <Button variant="primary" size="sm" onClick={() => copyToClipboard(newKey.rawKey, "key")}>
                  {copied === "key" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === "key" ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>

            <div className="mt-4">
              <div className="font-medium text-sm">MCP config snippet</div>
              <p className="mt-1 text-base-content/60 text-xs">
                Paste into your <code>claude_desktop_config.json</code> (or any MCP-aware client).
              </p>
              <div className="mt-2 flex items-start gap-2">
                <pre className="flex-1 overflow-x-auto rounded bg-base-200 px-3 py-2 font-mono text-xs">{mcpConfigSnippet}</pre>
                <Button variant="primary" size="sm" onClick={() => copyToClipboard(mcpConfigSnippet, "config")}>
                  {copied === "config" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === "config" ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>

            <div className="card-actions mt-2 justify-end">
              <Button variant="ghost" size="sm" onClick={() => setNewKey(null)}>
                Done
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Create new key</h2>

          {createError && (
            <div role="alert" className="alert alert-error text-sm">
              <span>{createError}</span>
            </div>
          )}

          <div className="form-control">
            <label className="label" htmlFor="key-name">
              <span className="label-text">Name</span>
            </label>
            <input
              id="key-name"
              type="text"
              className="input input-bordered"
              placeholder="e.g. Claude Desktop"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              disabled={isPending}
              aria-label="Name"
            />
          </div>

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Scopes</legend>
            <div className="grid gap-2 md:grid-cols-2">
              {availableScopes.map((scope) => (
                <label key={scope} className="label cursor-pointer justify-start gap-2">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selectedScopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                    disabled={isPending}
                    aria-label={scope}
                  />
                  <code className="font-mono text-sm">{scope}</code>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="form-control">
            <label className="label" htmlFor="key-expires">
              <span className="label-text">Expiration (optional)</span>
            </label>
            <input
              id="key-expires"
              type="datetime-local"
              className="input input-bordered"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              disabled={isPending}
            />
          </div>

          <div className="card-actions justify-end">
            <Button variant="primary" loading={isPending} disabled={isPending || !name.trim() || selectedScopes.length === 0} onClick={handleCreate}>
              {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
              Create key
            </Button>
          </div>
        </div>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Active keys</h2>
          {keys.length === 0 ? (
            <p className="text-base-content/60 text-sm">No active API keys. Create one above to get started.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Scopes</th>
                    <th>Created</th>
                    <th>Last used</th>
                    <th>Expires</th>
                    <th className="w-12" />
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <td className="font-medium">{k.name}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {k.scopes.map((s) => (
                            <code key={s} className="rounded bg-base-200 px-1.5 py-0.5 font-mono text-xs">
                              {s}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td className="text-sm">{formatDate(k.createdAt)}</td>
                      <td className="text-sm">{formatDate(k.lastUsedAt)}</td>
                      <td className="text-sm">{formatDate(k.expiresAt)}</td>
                      <td>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-error"
                          loading={isPending}
                          onClick={() => handleRevoke(k.id, k.name)}
                          aria-label={`Revoke key ${k.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-2">
            <Link href={oauthClientsHref} className="text-primary text-sm hover:underline">
              View OAuth clients &rarr;
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/developer/api-keys-panel.test.tsx"`
Expected: PASS (create reveals key, table renders, OAuth link present, revoke carries orgId).

**Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.tsx" "apps/platform/src/app/orgs/[orgId]/developer/api-keys-panel.test.tsx"
git commit -m "feat(platform): developer API-keys panel (actions-as-props)"
```

---

## Task 4: Platform `/orgs/[orgId]/developer` page

The Server Component. Verifies the org is owned by the platform user (mirroring the integrations page), loads data via `loadDeveloperPageData(orgId)`, renders `<PageHeader>` + `<ApiKeysPanel>` wired with the server actions. Renders a not-found / forbidden state when the loader returns `null`.

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/developer/page.tsx`

**Step 1: Write the page (no separate unit test — covered by actions + panel tests; verified by build)**

Create `apps/platform/src/app/orgs/[orgId]/developer/page.tsx`:

```tsx
import { PageHeader } from "@playaos/ui-kit";

import { ApiKeysPanel } from "./api-keys-panel";
import { createApiKeyAction, loadDeveloperPageData, revokeApiKeyAction } from "./actions";

export const dynamic = "force-dynamic";

interface OrgDeveloperProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgDeveloperPage({ params }: OrgDeveloperProps) {
  const { orgId } = await params;

  // loadDeveloperPageData enforces super_admin-of-org and returns null otherwise.
  const data = await loadDeveloperPageData(orgId);

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Developer" className="mb-4" />
        <p className="text-base-content/60">
          Organization not found, or you do not have permission to manage its API keys.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Developer"
        subtitle="API keys for the PlayaOS MCP server and REST API. Keys are shown once on creation — store them somewhere safe."
        className="mb-6"
      />

      <ApiKeysPanel
        orgId={orgId}
        oauthClientsHref={`/orgs/${orgId}/integrations`}
        keys={data.keys}
        mcpUrl={data.mcpUrl}
        availableScopes={data.availableScopes}
        actions={{ createKey: createApiKeyAction, revokeKey: revokeApiKeyAction }}
      />
    </div>
  );
}
```

> **Confirm `PageHeader` accepts a string `subtitle`** (the integrations page passes `subtitle={org.name}`, so a string is fine). Do not pass an `<h1>` yourself — `PageHeader` wraps `title` in `<h1>`.

**Step 2: Add the "Developer" link to the org dashboard actions (discoverability)**

Modify `apps/platform/src/app/orgs/[orgId]/page.tsx` — add a Developer link alongside the existing Settings + Integrations buttons in the `PageHeader` `actions`:

```tsx
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/developer`}>Developer</Link>
            </Button>
```

(Place it after the Integrations `<Button>` inside the existing `<>...</>` fragment.)

**Step 3: Build the platform app**

Run: `pnpm --filter @playa-os/platform run build`
Expected: build succeeds — no RSC boundary errors, no `postgres`-in-client-bundle error (DB access stays behind the `"use server"` actions file).

**Step 4: Run the full platform test suite**

Run: `pnpm --filter @playa-os/platform exec vitest run`
Expected: PASS (new developer tests + existing platform tests).

**Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/developer/page.tsx" "apps/platform/src/app/orgs/[orgId]/page.tsx"
git commit -m "feat(platform): /orgs/[orgId]/developer page + dashboard link"
```

---

## Task 5: Remove the portal developer settings surface + hub card

Delete the portal developer route (page, panel, actions, test) and the "Developer" card on the settings hub. Clean up any now-unused imports (`Code2` from lucide if nothing else uses it). The `invalidate.settingsDeveloper` cache key may now be unused — remove it only if nothing else references it.

**Files:**
- Delete: `apps/portal/src/app/admin/settings/developer/page.tsx`
- Delete: `apps/portal/src/app/admin/settings/developer/api-keys-panel.tsx`
- Delete: `apps/portal/src/app/admin/settings/developer/actions.ts`
- Delete: `apps/portal/src/app/admin/settings/developer/actions.test.ts`
- Modify: `apps/portal/src/app/admin/settings/page.tsx` (remove the Developer card + unused `Code2` import)
- Possibly modify: the portal cache helper that defines `invalidate.settingsDeveloper` (only if it becomes unused)

**Step 1: Delete the route directory**

```bash
git rm "apps/portal/src/app/admin/settings/developer/page.tsx" \
       "apps/portal/src/app/admin/settings/developer/api-keys-panel.tsx" \
       "apps/portal/src/app/admin/settings/developer/actions.ts" \
       "apps/portal/src/app/admin/settings/developer/actions.test.ts"
```

(If the directory has no other files, it is removed automatically.)

**Step 2: Remove the Developer card from the settings hub**

In `apps/portal/src/app/admin/settings/page.tsx`, delete the entire `{/* Developer */}` card block (the `<div className="card bg-base-100 shadow">…Manage API keys &rarr;…</div>` — lines 123–138 in the current file). Then remove `Code2` from the lucide-react import on line 5 (verify `Code2` is not used elsewhere in the file first: `grep -n "Code2" apps/portal/src/app/admin/settings/page.tsx` — after deleting the card there should be zero remaining uses; if so drop `Code2` from the import list).

**Step 3: Check for orphaned `invalidate.settingsDeveloper`**

Run: `grep -rn "settingsDeveloper" apps/portal/src packages --include="*.ts" --include="*.tsx" | grep -v ".test."`
- If the only remaining hit is the definition (in the portal cache helper), remove that definition.
- If there are no hits at all, nothing to do.
- Do **not** remove it if any other live code references it.

**Step 4: Verify the portal builds + lints + tests clean after removals**

Run these (the spec's removal verification path):

```
pnpm --filter @playa-os/portal run build
pnpm --filter @playa-os/portal exec vitest run
npx biome check apps/portal/src
```

Expected: build succeeds (no dangling imports of the deleted route), tests pass (the deleted `actions.test.ts` is gone; no other test imports the removed module — confirm with `grep -rn "settings/developer" apps/portal/src` returning nothing), biome clean.

> If any other file imports from `./admin/settings/developer/*` (run `grep -rn "settings/developer" apps/portal`), update or remove that reference. Based on the survey, only the hub card linked to it via a hardcoded `href` string (not an import), so the build should be clean once the card is gone.

**Step 5: Commit**

```bash
git add -A apps/portal/src/app/admin/settings
git commit -m "chore(portal): remove developer API-key settings (moved to platform)"
```

---

## Task 6: Whole-repo verification gate

Run the full cross-package verification (the spec's verify path) and fix any failures anywhere they surface — no "not my problem".

**Files:** none (verification only).

**Step 1: Biome (lint) across the touched surfaces**

Run: `npx biome check apps/platform/src apps/portal/src`
Expected: 0 errors. Fix with `npx biome check --write <path>` for formatting, then re-run.

**Step 2: Unit tests across all affected packages**

Run:

```
pnpm --filter @playa-os/platform exec vitest run
pnpm --filter @playa-os/portal exec vitest run
```

Expected: all PASS. (Pre-existing DB-integration failures noted in CLAUDE.md — `rate-limits.integration.test.ts`, `dues-views.integration.test.ts`, email-client env-leak tests — are unrelated; do not chase them, but do not introduce new failures.)

**Step 3: Platform typecheck**

Run: `pnpm --filter @playa-os/platform exec tsc`
Expected: no errors.

**Step 4: Build both Next.js apps**

Run:

```
pnpm --filter @playa-os/platform run build
pnpm --filter @playa-os/portal run build
```

Expected: both succeed. The platform build must not pull `postgres` into the client bundle (DB access is behind the `"use server"` actions file).

**Step 5: Final commit (only if Step 1–4 required fixups)**

```bash
git add -A
git commit -m "chore: verification fixups for platform developer API keys"
```

---

## Done criteria

- Platform server actions (`createApiKeyAction` / `revokeApiKeyAction` / `loadDeveloperPageData`) take explicit `orgId`, gate on `requireOrgAccess`, reuse the `@playa-os/db` key helpers directly, return the raw key only from create, and never leak the hash. Ported portal `actions.test.ts` assertions pass. No tRPC router, no api-client, no `appRouter` import added.
- Authz uses the shared `requireOrgAccess` helper from the org-admins plan — no new authz helper in this slice.
- Platform `/orgs/[orgId]/developer` page renders the table + create form + raw-key-shown-once reveal (copy-to-clipboard) + OAuth-clients link, wired via actions-as-props; reachable from the org dashboard.
- Portal developer settings route + settings-hub Developer card are removed; portal builds/tests/lints clean.
- The api-key **verification** path (`validateApiKey` / `keyHash`) and the `@playa-os/db` helpers + `apiKeys` schema are **unchanged**.
- `npx biome check`, all package `vitest run`s, `@playa-os/platform tsc`, and both Next.js builds pass.
