# PLA-488/(3) Embed surface — endpoints + SDK + hooks

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task includes Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Expose the waiver flow to external camps. Two new embed endpoints (`GET /api/embed/v1/waivers/:orgId/active`, `POST /api/embed/v1/waivers/sign`), corresponding `client.waivers.{active, sign}` SDK methods, a new `getEmbed` helper, two TanStack-Query hooks (`useActiveWaiver` + `useSignWaiver`), and a `keys.waivers` entry. Endpoint auth mirrors `/api/embed/v1/applications` exactly: `X-Camp-Key` required, optional `Authorization: Bearer` for the Bearer-applicant path.

**Architecture:** Read endpoint queries `documents WHERE org_id=auth.orgId AND document_type='waiver' AND is_active AND year=currentYear LIMIT 1`. Sign endpoint runs a single Drizzle transaction via `dbAdmin` (service_role, per spec §1): insert `document_signatures` with the right anchor combination (anonymous → `application_id` only; Bearer → both anchors), upload the base64-PNG signature to `signature-images/{orgId}/{signatureId}.png`, UPDATE row with the image path, call `buildSignedPdf`, UPDATE row with `signed_pdf_path`. Returns `{ signatureId }` only — no PII leak. Conflict on partial-unique-index 23505 → 409. SDK side adds `getEmbed<T>` (mirrors `postEmbed<T>`) and the `waivers` namespace. React hooks wrap them in TanStack Query.

**Tech Stack:** Next.js Route Handlers (`NextRequest`), Drizzle ORM, `dbAdmin` from `@playa-os/db`, `authenticateEmbedSubmissionRequest` + `embedApiHeaders` (existing helpers), `buildSignedPdf` (Plan 1), Supabase Storage `uploadFile`, `@playaos/api-client`, `@tanstack/react-query`, Vitest, `@testing-library/react` for hook tests.

**Source spec:** `docs/superpowers/specs/2026-05-19-pla-488-waiver-sign-flow-design.md` — Sections 3.B / 3.C / 3.D / 3.E.

**Dependencies on other PLA-488 plans:** **Plan (1)** — requires (a) the `application_id` column + partial unique indexes, (b) the `signature-images` + `signed-pdfs` Supabase Storage buckets, (c) the `buildSignedPdf` helper. Independent of Plan (2).

---

## File structure

| File | Status | Responsibility |
|---|---|---|
| `src/app/api/embed/v1/waivers/[orgId]/active/route.ts` | Create | GET active waiver for the org+current year |
| `src/app/api/embed/v1/waivers/[orgId]/active/route.test.ts` | Create | Auth, 404, success, CORS preflight |
| `src/app/api/embed/v1/waivers/sign/route.ts` | Create | POST signature (anonymous or Bearer) |
| `src/app/api/embed/v1/waivers/sign/route.test.ts` | Create | Auth, Zod validation, anchor combinations, duplicate 409, PDF generated, signer-name echo absent |
| `packages/api-client/src/client.ts` | Modify | Add `getEmbed<T>`, add `waivers` namespace |
| `packages/api-client/src/types.ts` | Modify | Add `Waiver`, `WaiverSignPayload`, `WaiverSignResponse`, re-export `WaiverContent`/`WaiverSection` |
| `packages/api-client/src/client.test.ts` | Modify | Add tests for `client.waivers.active` + `client.waivers.sign` |
| `packages/react/src/query-keys.ts` | Modify | Add `keys.waivers` |
| `packages/react/src/hooks/use-active-waiver.ts` | Create | `useActiveWaiver(orgId)` query hook |
| `packages/react/src/hooks/use-sign-waiver.ts` | Create | `useSignWaiver({ accessToken? })` mutation hook |
| `packages/react/src/hooks/hooks.test.tsx` | Modify | Add `useActiveWaiver` + `useSignWaiver` tests |
| `packages/react/src/index.ts` | Modify | Re-export new hooks |

`WaiverContent` shared-type extraction (open question in spec) is **out of scope** here — Plan (3) declares the SDK types locally (mirrors the in-portal `WaiverContent` shape verbatim) until the shared-package decision lands. Documented as a `// TODO(PLA-XXX): replace with shared waivers-schema import` comment.

---

## Task 1: SDK types — `Waiver`, `WaiverSignPayload`, `WaiverSignResponse`

**Files:**
- Modify: `packages/api-client/src/types.ts`

**Dependencies:** Plan (1) merged (or at least the schema migration applied locally if developing in parallel).

**Verification:** `pnpm --filter @playaos/api-client exec tsc --noEmit` clean.

**Approval Gate:** none

**Linear Sync:** Move PLA-488/(3) to **In Progress**, comment "Starting embed surface. Blocked-on-but-merged: Plan (1)."

- [ ] **Step 1.1: Append types to `packages/api-client/src/types.ts`**

```ts
// PLA-488: waiver embed surface.
// NOTE: WaiverSection / WaiverContent intentionally duplicated from
// src/lib/waivers/types.ts until the shared-package decision lands.
// TODO(PLA-XXX): replace with shared waivers-schema import.

export interface WaiverSection {
  id: string;
  heading: string;
  body: string;
  required: boolean;
}

export interface WaiverContent {
  title: string;
  sections: WaiverSection[];
  effectiveDate?: string;
  orgFields?: {
    campName?: string;
    eventYear?: number;
  };
}

export interface Waiver {
  id: string;
  version: number;
  name: string;
  year: number;
  content: WaiverContent;
}

export interface WaiverSignPayload {
  waiverId: string;
  applicationId: string;
  signerName: string;
  /** base64 PNG data URL — required (drawn-canvas signature). */
  signatureImageData: string;
}

export interface WaiverSignResponse {
  signatureId: string;
}
```

- [ ] **Step 1.2: Typecheck**

```bash
pnpm --filter @playaos/api-client exec tsc --noEmit
```

Expected: clean (types are file-local until Task 2 wires them).

- [ ] **Step 1.3: Commit**

```bash
git add packages/api-client/src/types.ts
git commit -m "feat(api-client): Waiver / WaiverSignPayload / WaiverSignResponse types (PLA-488)"
```

---

## Task 2: SDK — `getEmbed<T>` helper + `client.waivers` namespace (TDD)

**Files:**
- Modify: `packages/api-client/src/client.ts`
- Modify: `packages/api-client/src/client.test.ts`

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playaos/api-client exec vitest run`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 2.1: Add failing tests** — append to `packages/api-client/src/client.test.ts`:

```ts
import type { Waiver, WaiverSignPayload, WaiverSignResponse } from "./types.js";

describe("client.waivers.active", () => {
  it("GETs /api/embed/v1/waivers/{orgId}/active with X-Camp-Key", async () => {
    const waiver: Waiver = {
      id: "doc-1",
      version: 2,
      name: "2026 Camp Waiver",
      year: 2026,
      content: { title: "2026 Camp Waiver", sections: [{ id: "s1", heading: "H", body: "B", required: true }] },
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(waiver), { status: 200, headers: { "content-type": "application/json" } }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    const result = await client.waivers.active("org-1");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/org-1/active",
      expect.objectContaining({ headers: expect.objectContaining({ "X-Camp-Key": "pk_live_abc" }) }),
    );
    expect(result).toEqual(waiver);
  });

  it("throws ApiClientError on 404 (no active waiver)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "No active waiver" }), { status: 404 }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });
    await expect(client.waivers.active("org-1")).rejects.toMatchObject({ status: 404 });
  });
});

describe("client.waivers.sign", () => {
  const PAYLOAD: WaiverSignPayload = {
    waiverId: "doc-1",
    applicationId: "app-1",
    signerName: "Ada Lovelace",
    signatureImageData: "data:image/png;base64,aGVsbG8=",
  };

  it("POSTs /api/embed/v1/waivers/sign with X-Camp-Key, returns { signatureId }", async () => {
    const response: WaiverSignResponse = { signatureId: "sig-1" };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(response), { status: 201, headers: { "content-type": "application/json" } }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    const result = await client.waivers.sign(PAYLOAD);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/sign",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(PAYLOAD),
        headers: expect.objectContaining({
          "X-Camp-Key": "pk_live_abc",
          "Content-Type": "application/json",
        }),
      }),
    );
    expect(result).toEqual(response);
  });

  it("forwards Bearer accessToken when provided", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ signatureId: "sig-2" }), { status: 201 }),
    );
    const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_abc" });

    await client.waivers.sign(PAYLOAD, { accessToken: "jwt.value" });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://test.playaos.app/api/embed/v1/waivers/sign",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer jwt.value" }),
      }),
    );
  });
});
```

- [ ] **Step 2.2: Run; expect FAIL** (`client.waivers` undefined).

```bash
pnpm --filter @playaos/api-client exec vitest run
```

- [ ] **Step 2.3: Add `getEmbed<T>` + `waivers` namespace to `client.ts`**

```ts
// Add the imports (modify the existing `import type { ... } from "./types.js"` block):
import type {
  Application,
  ApplicationCreatePayload,
  ApplicationCreateResponse,
  ApplicationStatus,
  DuesStatus,
  Member,
  MemberRole,
  OrgConfig,
  PaymentPageResponse,
  Shift,
  Waiver,
  WaiverSignPayload,
  WaiverSignResponse,
} from "./types.js";

// Add this helper alongside `postEmbed`:
async function getEmbed<T>(url: string, campKey: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    headers: { "X-Camp-Key": campKey },
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

// Add a `waivers` field to PlayaOSClient (alongside `applications` / `dues` / etc.):
  readonly waivers = {
    active: (orgId: string, opts?: { signal?: AbortSignal }): Promise<Waiver> =>
      getEmbed<Waiver>(
        buildEmbedUrl(this.baseUrl, `/waivers/${encodeURIComponent(orgId)}/active`),
        this.apiKey,
        opts?.signal,
      ),

    sign: (
      payload: WaiverSignPayload,
      opts?: { accessToken?: string; signal?: AbortSignal },
    ): Promise<WaiverSignResponse> =>
      postEmbed<WaiverSignResponse>(buildEmbedUrl(this.baseUrl, "/waivers/sign"), this.apiKey, payload, opts),
  };
```

- [ ] **Step 2.4: Run; expect PASS**

```bash
pnpm --filter @playaos/api-client exec vitest run
```

- [ ] **Step 2.5: Build the SDK package**

```bash
pnpm --filter @playaos/api-client run build
```

Downstream `@playaos/react` needs the new types in `dist/`.

- [ ] **Step 2.6: Commit**

```bash
git add packages/api-client/src/client.ts packages/api-client/src/client.test.ts
git commit -m "feat(api-client): client.waivers.{active,sign} + getEmbed helper (PLA-488)"
```

---

## Task 3: `keys.waivers` query-key

**Files:**
- Modify: `packages/react/src/query-keys.ts`

**Dependencies:** Task 2

**Verification:** `pnpm --filter @playaos/react exec tsc --noEmit`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 3.1: Add `waivers` entry**

```ts
// Append inside the keys object, after `org`:
  waivers: {
    all: () => ["@playaos", "waivers"] as const,
    active: (orgId: string) => ["@playaos", "waivers", "active", orgId] as const,
  },
```

- [ ] **Step 3.2: Typecheck**

```bash
pnpm --filter @playaos/react exec tsc --noEmit
```

- [ ] **Step 3.3: Commit**

```bash
git commit -am "feat(react): keys.waivers query-key entry (PLA-488)"
```

---

## Task 4: `useActiveWaiver` hook (TDD)

**Files:**
- Create: `packages/react/src/hooks/use-active-waiver.ts`
- Modify: `packages/react/src/hooks/hooks.test.tsx`
- Modify: `packages/react/src/index.ts`

**Dependencies:** Task 3

**Verification:** `pnpm --filter @playaos/react exec vitest run`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 4.1: Write failing test** — append to `hooks.test.tsx` (next to the existing `useApplicationSubmit` block):

```tsx
import type { Waiver } from "@playaos/api-client";
import { useActiveWaiver } from "./use-active-waiver.js";

const WAIVER: Waiver = {
  id: "doc-1",
  version: 2,
  name: "2026 Camp Waiver",
  year: 2026,
  content: { title: "2026 Camp Waiver", sections: [{ id: "s1", heading: "H", body: "B", required: true }] },
};

describe("useActiveWaiver", () => {
  it("returns the active waiver on success", async () => {
    const client = makeClient();
    vi.spyOn(client.waivers, "active").mockResolvedValue(WAIVER);
    const qc = makeQC();

    const { result } = renderHook(() => useActiveWaiver("org-1"), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(WAIVER);
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("No active waiver") as ApiClientError;
    vi.spyOn(client.waivers, "active").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useActiveWaiver("org-1"), { wrapper: makeWrapper(client, qc) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(err);
  });

  it("does not fetch when orgId is empty", async () => {
    const client = makeClient();
    const spy = vi.spyOn(client.waivers, "active").mockResolvedValue(WAIVER);
    const qc = makeQC();

    const { result } = renderHook(() => useActiveWaiver(""), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(spy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 4.2: Run; expect FAIL** (module not found).

```bash
pnpm --filter @playaos/react exec vitest run
```

- [ ] **Step 4.3: Implement `use-active-waiver.ts`**

```ts
import type { ApiClientError, Waiver } from "@playaos/api-client";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

export function useActiveWaiver(orgId: string): UseQueryResult<Waiver, ApiClientError> {
  const client = usePlayaOSClient();
  return useQuery({
    queryKey: keys.waivers.active(orgId),
    queryFn: ({ signal }) => client.waivers.active(orgId, { signal }),
    enabled: Boolean(orgId),
  });
}
```

- [ ] **Step 4.4: Re-export from `index.ts`**

```ts
export { useActiveWaiver } from "./hooks/use-active-waiver.js";
```

- [ ] **Step 4.5: Run; expect PASS**

```bash
pnpm --filter @playaos/react exec vitest run
```

- [ ] **Step 4.6: Commit**

```bash
git add packages/react/src/hooks/use-active-waiver.ts packages/react/src/hooks/hooks.test.tsx packages/react/src/index.ts
git commit -m "feat(react): useActiveWaiver hook (PLA-488)"
```

---

## Task 5: `useSignWaiver` hook (TDD)

**Files:**
- Create: `packages/react/src/hooks/use-sign-waiver.ts`
- Modify: `packages/react/src/hooks/hooks.test.tsx`
- Modify: `packages/react/src/index.ts`

**Dependencies:** Task 4

**Verification:** `pnpm --filter @playaos/react exec vitest run`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 5.1: Write failing tests** — append to `hooks.test.tsx`:

```tsx
import type { WaiverSignPayload, WaiverSignResponse } from "@playaos/api-client";
import { useSignWaiver } from "./use-sign-waiver.js";

describe("useSignWaiver", () => {
  const PAYLOAD: WaiverSignPayload = {
    waiverId: "doc-1",
    applicationId: "app-1",
    signerName: "Ada Lovelace",
    signatureImageData: "data:image/png;base64,aGVsbG8=",
  };
  const RESP: WaiverSignResponse = { signatureId: "sig-1" };

  it("returns { signatureId } on success", async () => {
    const client = makeClient();
    const signSpy = vi.spyOn(client.waivers, "sign").mockResolvedValue(RESP);
    const qc = makeQC();

    const { result } = renderHook(() => useSignWaiver(), { wrapper: makeWrapper(client, qc) });
    await result.current.mutateAsync(PAYLOAD);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(RESP);
    expect(signSpy).toHaveBeenCalledWith(PAYLOAD, { accessToken: undefined });
  });

  it("forwards accessToken option to client.waivers.sign", async () => {
    const client = makeClient();
    const signSpy = vi.spyOn(client.waivers, "sign").mockResolvedValue(RESP);
    const qc = makeQC();

    const { result } = renderHook(() => useSignWaiver({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });
    await result.current.mutateAsync(PAYLOAD);

    expect(signSpy).toHaveBeenCalledWith(PAYLOAD, { accessToken: "jwt.value" });
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("signerName required") as ApiClientError;
    vi.spyOn(client.waivers, "sign").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useSignWaiver(), { wrapper: makeWrapper(client, qc) });
    await expect(result.current.mutateAsync(PAYLOAD)).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(err);
  });

  it("invalidates cached waivers queries on success", async () => {
    const client = makeClient();
    vi.spyOn(client.waivers, "sign").mockResolvedValue(RESP);
    const qc = makeQC();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useSignWaiver(), { wrapper: makeWrapper(client, qc) });
    await result.current.mutateAsync(PAYLOAD);

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.waivers.all() });
  });
});
```

- [ ] **Step 5.2: Run; expect FAIL.**

- [ ] **Step 5.3: Implement `use-sign-waiver.ts`** — mirrors `use-application-submit.ts` exactly:

```ts
import type { ApiClientError, WaiverSignPayload, WaiverSignResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseSignWaiverOptions {
  /** Pass a PlayaOS IdP JWT (PLA-573 Bearer path) to attribute the signature to a known profile. */
  accessToken?: string;
}

export function useSignWaiver(
  options?: UseSignWaiverOptions,
): UseMutationResult<WaiverSignResponse, ApiClientError, WaiverSignPayload> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (payload: WaiverSignPayload) =>
      client.waivers.sign(payload, { accessToken: options?.accessToken }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.waivers.all() });
    },
  });
}
```

- [ ] **Step 5.4: Re-export from `index.ts`**

```ts
export { useSignWaiver } from "./hooks/use-sign-waiver.js";
```

- [ ] **Step 5.5: Run; expect PASS.**

```bash
pnpm --filter @playaos/react exec vitest run
```

- [ ] **Step 5.6: Build the react package**

```bash
pnpm --filter @playaos/react run build
```

- [ ] **Step 5.7: Commit**

```bash
git add packages/react/src/hooks/use-sign-waiver.ts packages/react/src/hooks/hooks.test.tsx packages/react/src/index.ts
git commit -m "feat(react): useSignWaiver hook (PLA-488)"
```

---

## Task 6: Embed read endpoint (`GET /waivers/[orgId]/active`) — TDD

**Files:**
- Create: `src/app/api/embed/v1/waivers/[orgId]/active/route.ts`
- Create: `src/app/api/embed/v1/waivers/[orgId]/active/route.test.ts`

**Dependencies:** Task 5 + Plan (1) merged.

**Verification:** `pnpm exec vitest run src/app/api/embed/v1/waivers/[orgId]/active/route.test.ts`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 6.1: Write failing tests** — mirror layout of `src/app/api/embed/v1/applications/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/embed/auth", () => ({ authenticateEmbedSubmissionRequest: vi.fn() }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: vi.fn() },
    },
  },
}));

const { authenticateEmbedSubmissionRequest } = await import("@/lib/embed/auth");
const { dbAdmin } = await import("@playa-os/db");
const { OPTIONS, GET } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedSubmissionRequest);
const mockFindFirst = vi.mocked(dbAdmin.query.documents.findFirst);

const AUTHED = { orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null } as const;

const WAIVER_ROW = {
  id: "doc-1",
  version: 2,
  name: "2026 Camp Waiver",
  year: 2026,
  content: { title: "2026 Camp Waiver", sections: [{ id: "s1", heading: "H", body: "B", required: true }] },
};

function makeRequest(orgId = "org-1") {
  return new Request(`https://app.playaos.app/api/embed/v1/waivers/${orgId}/active`, {
    method: "GET",
    headers: { "x-camp-key": "pk_live_abc" },
  }) as unknown as NextRequest;
}

describe("OPTIONS /api/embed/v1/waivers/[orgId]/active", () => {
  it("returns 204 + CORS headers", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });
});

describe("GET /api/embed/v1/waivers/[orgId]/active", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(AUTHED);
    mockFindFirst.mockResolvedValue(WAIVER_ROW as never);
  });

  it("returns 200 with the active waiver", async () => {
    const res = await GET(makeRequest(), { params: Promise.resolve({ orgId: "org-1" }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(WAIVER_ROW);
  });

  it("returns 401 when path orgId does not match auth.orgId", async () => {
    mockAuth.mockResolvedValue({ ...AUTHED, orgId: "org-2" });
    const res = await GET(makeRequest("org-1"), { params: Promise.resolve({ orgId: "org-1" }) });
    expect(res.status).toBe(401);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns 404 when no active waiver exists for the current year", async () => {
    mockFindFirst.mockResolvedValueOnce(undefined as never);
    const res = await GET(makeRequest(), { params: Promise.resolve({ orgId: "org-1" }) });
    expect(res.status).toBe(404);
  });

  it("propagates auth error status (e.g. 429 rate limit)", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Too many requests", status: 429 });
    const res = await GET(makeRequest(), { params: Promise.resolve({ orgId: "org-1" }) });
    expect(res.status).toBe(429);
  });
});
```

- [ ] **Step 6.2: Run; expect FAIL**

- [ ] **Step 6.3: Implement `route.ts`**

```ts
import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess } from "@/lib/api/auth";
import { authenticateEmbedSubmissionRequest } from "@/lib/embed/auth";
import { embedApiHeaders } from "@/lib/embed/security";
import { dbAdmin } from "@playa-os/db";
import { documents } from "@playa-os/db";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * GET /api/embed/v1/waivers/[orgId]/active — returns the active waiver for
 * the camp's current year. X-Camp-Key required; the path orgId must match
 * the resolved auth.orgId.
 */
export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ orgId: string }> },
) {
  const auth = await authenticateEmbedSubmissionRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  const { orgId: pathOrgId } = await ctx.params;
  if (pathOrgId !== auth.orgId) {
    return apiError("Camp key does not match requested org", 401, embedApiHeaders());
  }

  const year = new Date().getFullYear();
  const row = await dbAdmin.query.documents.findFirst({
    columns: { id: true, version: true, name: true, year: true, content: true },
    where: and(
      eq(documents.orgId, auth.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      eq(documents.year, year),
    ),
  });

  if (!row) {
    return apiError("No active waiver for the current year", 404, embedApiHeaders());
  }

  return apiSuccess(row, 200, embedApiHeaders());
}
```

- [ ] **Step 6.4: Run; expect PASS**

```bash
pnpm exec vitest run "src/app/api/embed/v1/waivers/[orgId]/active/route.test.ts"
```

- [ ] **Step 6.5: Commit**

```bash
git add "src/app/api/embed/v1/waivers/[orgId]/active/"
git commit -m "feat(api/embed): GET /waivers/[orgId]/active (PLA-488)"
```

---

## Task 7: Embed sign endpoint (`POST /waivers/sign`) — TDD

**Files:**
- Create: `src/app/api/embed/v1/waivers/sign/route.ts`
- Create: `src/app/api/embed/v1/waivers/sign/route.test.ts`

**Dependencies:** Task 6

**Verification:** `pnpm exec vitest run src/app/api/embed/v1/waivers/sign/route.test.ts`

**Approval Gate:** **PAUSE** — production embed endpoint with PII (`signerName`, `ipAddress`) capture. Confirm: (a) anonymous path anchors only to `application_id`; (b) Bearer path anchors to both `application_id` AND `user_id`; (c) response body contains only `signatureId`; (d) 23505 unique-violation surfaces as 409.

**Linear Sync:** Comment on PLA-488/(3) before merging with the manually-verified anchor combinations: "Confirmed anonymous → application_id only; Bearer → both; response is `{ signatureId }` only."

- [ ] **Step 7.1: Write failing tests**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/embed/auth", () => ({ authenticateEmbedSubmissionRequest: vi.fn() }));
vi.mock("@/lib/documents/signed-pdf", () => ({ buildSignedPdf: vi.fn() }));
vi.mock("@/lib/storage/client", () => ({ uploadFile: vi.fn() }));

const findFirstWaiver = vi.fn();
const findFirstApp = vi.fn();
const insertReturning = vi.fn();
const insertValues = vi.fn(() => ({ returning: insertReturning }));
const insert = vi.fn(() => ({ values: insertValues }));
const updateWhere = vi.fn();
const updateSet = vi.fn(() => ({ where: updateWhere }));
const update = vi.fn(() => ({ set: updateSet }));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: (...a: unknown[]) => findFirstWaiver(...a) },
      applications: { findFirst: (...a: unknown[]) => findFirstApp(...a) },
    },
    insert: (...a: unknown[]) => insert(...a),
    update: (...a: unknown[]) => update(...a),
  },
  documents: {},
  documentSignatures: {},
  applications: {},
}));

const { authenticateEmbedSubmissionRequest } = await import("@/lib/embed/auth");
const { buildSignedPdf } = await import("@/lib/documents/signed-pdf");
const { uploadFile } = await import("@/lib/storage/client");
const { POST, OPTIONS } = await import("./route");

import type { NextRequest } from "next/server";

const mockAuth = vi.mocked(authenticateEmbedSubmissionRequest);
const AUTHED = { orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null } as const;
const AUTHED_BEARER = { orgId: "org-1", profileId: "profile-7", ip: "1.2.3.4", error: null } as const;

const VALID_BODY = {
  waiverId: "doc-1",
  applicationId: "app-1",
  signerName: "Ada Lovelace",
  signatureImageData: "data:image/png;base64,aGVsbG8=",
};

function makeRequest(body: unknown = VALID_BODY, headers: Record<string, string> = {}) {
  return new Request("https://app.playaos.app/api/embed/v1/waivers/sign", {
    method: "POST",
    headers: {
      "x-camp-key": "pk_live_abc",
      "content-type": "application/json",
      "x-forwarded-for": "1.2.3.4",
      ...headers,
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue(AUTHED);
  findFirstWaiver.mockResolvedValue({
    id: "doc-1",
    orgId: "org-1",
    source: "generated",
    filePath: null,
    content: { title: "T", sections: [{ id: "s", heading: "H", body: "B", required: true }] },
  });
  findFirstApp.mockResolvedValue({ id: "app-1", orgId: "org-1" });
  insertReturning.mockResolvedValue([{ id: "sig-1" }]);
  updateWhere.mockResolvedValue(undefined);
  vi.mocked(uploadFile).mockResolvedValue({ path: "org-1/sig-1.png" });
  vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
});

describe("OPTIONS /api/embed/v1/waivers/sign", () => {
  it("returns 204 + CORS headers", async () => {
    const res = await OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });
});

describe("POST /api/embed/v1/waivers/sign", () => {
  it("anonymous: inserts with application_id only, uploads signature, generates PDF, returns 201 { signatureId }", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        documentId: "doc-1",
        applicationId: "app-1",
        userId: null,
        orgId: "org-1",
        signerName: "Ada Lovelace",
        signatureType: "drawn",
        ipAddress: "1.2.3.4",
      }),
    );
    expect(uploadFile).toHaveBeenCalledWith("signature-images", "org-1/sig-1.png", expect.any(Buffer), "image/png");
    expect(buildSignedPdf).toHaveBeenCalled();
    expect(updateSet).toHaveBeenCalledWith({ signatureImagePath: "org-1/sig-1.png" });
    expect(updateSet).toHaveBeenCalledWith({ signedPdfPath: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
    const body = (await res.json()) as { signatureId: string };
    expect(body).toEqual({ signatureId: "sig-1" });
  });

  it("Bearer: also populates user_id from auth.profileId", async () => {
    mockAuth.mockResolvedValue(AUTHED_BEARER);
    await POST(makeRequest(VALID_BODY, { authorization: "Bearer good" }));
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "profile-7", applicationId: "app-1" }),
    );
  });

  it("does NOT leak signerName or applicationId in response body", async () => {
    const res = await POST(makeRequest());
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("signerName");
    expect(body).not.toHaveProperty("applicationId");
    expect(body).toEqual({ signatureId: "sig-1" });
  });

  it("returns 400 on Zod failure (missing signerName)", async () => {
    const res = await POST(makeRequest({ ...VALID_BODY, signerName: "" }));
    expect(res.status).toBe(400);
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("returns 400 on invalid base64 data URL", async () => {
    const res = await POST(makeRequest({ ...VALID_BODY, signatureImageData: "not-a-data-url" }));
    expect(res.status).toBe(400);
  });

  it("returns 404 when waiverId not found or wrong org", async () => {
    findFirstWaiver.mockResolvedValueOnce(undefined as never);
    const res = await POST(makeRequest());
    expect(res.status).toBe(404);
  });

  it("returns 404 when applicationId belongs to a different org", async () => {
    findFirstApp.mockResolvedValueOnce(undefined as never);
    const res = await POST(makeRequest());
    expect(res.status).toBe(404);
  });

  it("returns 409 on 23505 unique-violation (already signed)", async () => {
    const err = Object.assign(new Error("dup"), { code: "23505" });
    insertReturning.mockRejectedValueOnce(err);
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
  });

  it("returns 400 when X-Camp-Key missing", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "X-Camp-Key required", status: 400 });
    const res = await POST(makeRequest());
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 7.2: Run; expect FAIL.**

- [ ] **Step 7.3: Implement `route.ts`**

```ts
import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api/auth";
import { buildSignedPdf } from "@/lib/documents/signed-pdf";
import { authenticateEmbedSubmissionRequest } from "@/lib/embed/auth";
import { embedApiHeaders } from "@/lib/embed/security";
import { logError } from "@/lib/errors/logger";
import { uploadFile } from "@/lib/storage/client";
import { applications, dbAdmin, documentSignatures, documents } from "@playa-os/db";

export const dynamic = "force-dynamic";

const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

const signSchema = z.object({
  waiverId: z.string().uuid(),
  applicationId: z.string().uuid(),
  signerName: z.string().min(1, "signerName is required"),
  signatureImageData: z.string().regex(PNG_DATA_URL, "signatureImageData must be a base64 PNG data URL"),
});

function decodeDataUrl(dataUrl: string): Buffer {
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: embedApiHeaders() });
}

/**
 * POST /api/embed/v1/waivers/sign — anonymous or Bearer-authenticated applicant
 * signs the active waiver. X-Camp-Key required. Side effects: insert
 * document_signatures, upload signature PNG to signature-images/{orgId}/{id}.png,
 * generate signed PDF to signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf.
 * Returns 201 with { signatureId }; never echoes signerName/applicationId.
 */
export async function POST(request: NextRequest) {
  const auth = await authenticateEmbedSubmissionRequest(request);
  if (auth.error !== null) {
    return apiError(auth.error, auth.status, embedApiHeaders());
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiError("Invalid JSON", 400, embedApiHeaders());
  }

  const parsed = signSchema.safeParse(raw);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message ?? "Invalid request body", 400, embedApiHeaders());
  }
  const { waiverId, applicationId, signerName, signatureImageData } = parsed.data;

  // Verify waiver belongs to this org + active
  const waiver = await dbAdmin.query.documents.findFirst({
    columns: { id: true, orgId: true, source: true, filePath: true, content: true },
    where: and(
      eq(documents.id, waiverId),
      eq(documents.orgId, auth.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
    ),
  });
  if (!waiver) {
    return apiError("Waiver not found or inactive", 404, embedApiHeaders());
  }

  // Verify application belongs to this org
  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, auth.orgId)),
  });
  if (!application) {
    return apiError("Application not found", 404, embedApiHeaders());
  }

  const ipAddress = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip");

  // Insert with the right anchor combo. Bearer path populates both anchors
  // (user_id + application_id) for cross-reference traceability.
  let inserted: { id: string };
  try {
    const [row] = await dbAdmin
      .insert(documentSignatures)
      .values({
        documentId: waiverId,
        applicationId,
        userId: auth.profileId ?? null,
        orgId: auth.orgId,
        signerName,
        signatureType: "drawn",
        ipAddress,
      })
      .returning({ id: documentSignatures.id });
    inserted = row;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return apiError("Already signed", 409, embedApiHeaders());
    }
    logError(e, { action: "embed/waivers/sign/insert" });
    return apiError("Failed to record signature", 500, embedApiHeaders());
  }

  // Upload signature PNG
  const sigBuf = decodeDataUrl(signatureImageData);
  const sigPath = `${auth.orgId}/${inserted.id}.png`;
  try {
    const { path } = await uploadFile("signature-images", sigPath, sigBuf, "image/png");
    await dbAdmin
      .update(documentSignatures)
      .set({ signatureImagePath: path })
      .where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/uploadSignature", signatureId: inserted.id });
    // Continue — admin can re-stamp later from the row. Signature row stays.
  }

  // Build signed PDF
  try {
    const { pdfPath } = await buildSignedPdf({
      document: {
        id: waiver.id,
        orgId: waiver.orgId,
        source: (waiver.source ?? "generated") as "generated" | "uploaded",
        filePath: waiver.filePath ?? null,
        content: (waiver.content ?? null) as never,
      },
      signature: {
        id: inserted.id,
        signerName,
        signedAt: new Date().toISOString(),
        ipAddress,
        signatureType: "drawn",
        signatureImagePath: `${auth.orgId}/${inserted.id}.png`,
      },
    });
    await dbAdmin
      .update(documentSignatures)
      .set({ signedPdfPath: pdfPath })
      .where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/buildSignedPdf", signatureId: inserted.id });
    // Row stays; PDF can be regenerated later.
  }

  return apiSuccess({ signatureId: inserted.id }, 201, embedApiHeaders());
}
```

- [ ] **Step 7.4: Run; expect PASS.**

```bash
pnpm exec vitest run "src/app/api/embed/v1/waivers/sign/route.test.ts"
```

- [ ] **Step 7.5: Commit**

```bash
git add src/app/api/embed/v1/waivers/sign/
git commit -m "feat(api/embed): POST /waivers/sign with anchor-aware insert + PDF generation (PLA-488)"
```

---

## Task 8: Build, end-to-end smoke, PR

**Dependencies:** Task 7

**Verification:**
- `pnpm --filter @playa-os/portal exec tsc --noEmit`
- `pnpm --filter @playa-os/portal run build`
- `pnpm --filter @playaos/api-client run build`
- `pnpm --filter @playaos/react run build`
- `npx biome check "packages/api-client/src" "packages/react/src" "src/app/api/embed/v1/waivers"`
- `pnpm exec vitest run packages/api-client packages/react src/app/api/embed/v1/waivers`

**Approval Gate:** **PAUSE** — final diff + smoke before PR.

**Linear Sync:** Open draft PR; comment URL on PLA-488/(3). Cross-link Plan (1) PR if not yet merged.

- [ ] **Step 8.1: End-to-end manual smoke**

With Plan (1) merged + Plan (2) merged + a published waiver:

```bash
# In a test camp's docs app, install the new SDK:
# pnpm add @playaos/api-client @playaos/react
# Render <WaiverSignatureManualHarness /> or a small component using useActiveWaiver/useSignWaiver
```

Confirm:
- `GET /waivers/{orgId}/active` returns 200 with the published waiver
- `POST /waivers/sign` (anonymous, with `applicationId`) returns 201 + `{ signatureId }`
- A row exists in `document_signatures` with `application_id` set, `user_id` null, `signed_pdf_path` populated
- Existing admin signed-PDF download endpoint serves the file

- [ ] **Step 8.2: Run all verifications**

- [ ] **Step 8.3: Open draft PR**

```bash
linear-cli git pr PLA-488 --draft --title "feat(PLA-488/3): embed waiver endpoints + SDK + hooks"
```

Body must include:
- Endpoint contracts (X-Camp-Key required, optional Bearer)
- Anchor matrix (anonymous → application_id only; Bearer → both)
- Response shape (`{ signatureId }` only)
- The `// TODO(PLA-XXX)` comment on duplicated `WaiverContent` and the shared-package follow-up

- [ ] **Step 8.4: Comment on Linear**

```bash
linear-cli comments create PLA-488 --body "Embed surface PR opened (draft): <URL>. Unblocks Plan (4) <WaiverSignature> component."
```

---

## Self-Review

### 1. Spec coverage check

| Spec section | Tasks |
|---|---|
| §3.B Embed read endpoint | Task 6 |
| §3.C Embed sign endpoint (anchor combos, PDF, 409 on dup) | Task 7 |
| §3.D SDK (`client.waivers.{active,sign}` + `getEmbed`) | Tasks 1 + 2 |
| §3.E React hooks (`useActiveWaiver`, `useSignWaiver`) | Tasks 4 + 5 |
| `keys.waivers` entry | Task 3 |
| X-Camp-Key + optional Bearer auth model | Tasks 6 + 7 (uses existing `authenticateEmbedSubmissionRequest`) |
| `signature-images/{orgId}/{signatureId}.png` storage path | Task 7 |
| Returns `{ signatureId }` only (no PII echo) | Task 7 tests |

Not covered (out of scope per spec):
- `<WaiverSignature>` component (→ Plan 4)
- Shared `WaiverContent` package extraction (open question — left as TODO comment)
- Storybook story / docs app demo (→ Plan 4)

### 2. Placeholder scan

No "TODO", "TBD", or "implement later" markers in step bodies. One `// TODO(PLA-XXX): replace with shared waivers-schema import` comment in Task 1's emitted code — this is intentional and tracked in the spec's open-questions section, not a plan placeholder.

### 3. Type consistency check (cross-references)

- Column names: `applicationId` (Drizzle) / `application_id` (SQL) — matches Plan 1's migration.
- Helper name: `buildSignedPdf` — imported from `@/lib/documents/signed-pdf` (Plan 1).
- Storage paths:
  - `signature-images/{orgId}/{signatureId}.png` — written in Task 7 (`${auth.orgId}/${inserted.id}.png` relative to the bucket).
  - `signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf` — produced by `buildSignedPdf` (returned in `pdfPath`).
- Hook names: `useActiveWaiver`, `useSignWaiver` — matches spec §3.E and the user's brief.
- SDK namespace: `client.waivers.{active, sign}` with `getEmbed` helper — matches spec §3.D.
- Type imports: `Waiver`, `WaiverSignPayload`, `WaiverSignResponse` exported from `@playaos/api-client`; consumed by `@playaos/react` hook signatures.
- Namespace gotcha: `@playa-os/db` (with hyphen) for db/schema imports in route handlers; `@playaos/api-client` / `@playaos/react` (no hyphen) for the SDK + hooks. Matches CLAUDE.md and is consistent across all tasks.
- Anchor matrix:
  - Anonymous (auth.profileId = null) → `userId: null, applicationId: <body>`
  - Bearer (auth.profileId set) → `userId: auth.profileId, applicationId: <body>` (both)
  Matches spec §3.C exactly.
- Embed route auth: uses `authenticateEmbedSubmissionRequest` from `@/lib/embed/auth` — same helper as `/api/embed/v1/applications/route.ts`. Pattern preserved.
