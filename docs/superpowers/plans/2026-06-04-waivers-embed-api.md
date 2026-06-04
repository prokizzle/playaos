# Waivers Embed API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-home the deleted waiver embed endpoints into `services/api` and add signature-status + signed-PDF retrieval, restoring the API surface `@playaos/api-client` already expects.

**Architecture:** A new Hono router `services/api/src/routes/embed/waivers.ts` mounted at `/api/embed/v1/waivers`, mirroring `embed/applications.ts`. Auth via `authenticateEmbedSubmissionRequest` (X-Camp-Key + optional PlayaOS Bearer). Two endpoints are verbatim ports (`active`, `sign`); two are new (`status`, `pdf`) gated by anchor-ownership (applicationId or Bearer profileId). The api-client gains `status`/`signedPdf` methods + a `WaiverStatus` type.

**Tech Stack:** Hono, Drizzle (`@playa-os/db`), Zod, Vitest, Supabase Storage, `@playaos/api-client`.

**Spec:** `docs/superpowers/specs/2026-06-04-waivers-embed-api-design.md`

---

## File Structure

- **Create** `services/api/src/routes/embed/waivers.ts` — Hono router with 4 routes (active, sign, status, pdf).
- **Create** `services/api/src/routes/embed/__tests__/waivers.test.ts` — integration tests using `embedWaivers.request(...)`.
- **Modify** `services/api/src/index.ts` — import + mount the router.
- **Modify** `packages/api-client/src/types.ts` — add `WaiverStatus`.
- **Modify** `packages/api-client/src/client.ts` — add `getEmbedAuthed` helper + `waivers.status` / `waivers.signedPdf`.
- **Modify** `packages/api-client/src/index.ts` — export `WaiverStatus`.
- **Modify** `packages/api-client/src/client.test.ts` — tests for the two new methods.

### Reusable helper notes

- `authenticateEmbedSubmissionRequest(request: NextRequest)` (from `@playa-os/portal-infra/embed/auth`) only reads `request.headers`. In Hono pass `c.req.raw as unknown as NextRequest`. Returns `{ orgId, profileId: string | null, ip, error: null }` on success, or `{ orgId: null, profileId: null, ip: null, error: string, status: 400|401|429 }`. No `Authorization` header → anonymous path (`profileId: null`). Present-but-invalid Bearer → fails closed.
- `buildSignedPdf` from `@playa-os/portal-data/documents/signed-pdf`.
- `uploadFile`, `getSignedDownloadUrl` from `@playa-os/portal-infra/storage/client`.
- Storage buckets: `signature-images`, `signed-pdfs`. Signed PDFs are stored by `buildSignedPdf` and the path persisted to `documentSignatures.signedPdfPath`.

---

## Task 1: Scaffold router + `GET /:orgId/active` (verbatim port)

**Files:**
- Create: `services/api/src/routes/embed/waivers.ts`
- Create: `services/api/src/routes/embed/__tests__/waivers.test.ts`
- Modify: `services/api/src/index.ts`

- [ ] **Step 1: Write the failing test**

Create `services/api/src/routes/embed/__tests__/waivers.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

// --- mocks ---
const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));

const dbMock = vi.hoisted(() => ({
  query: {
    documents: { findFirst: vi.fn() },
    applications: { findFirst: vi.fn() },
    documentSignatures: { findFirst: vi.fn() },
  },
  insert: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({ db: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  documents: {},
  documentSignatures: {},
  applications: {},
}));

vi.mock("@playa-os/portal-data/documents/signed-pdf", () => ({ buildSignedPdf: vi.fn() }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { embedWaivers } from "../waivers";

function req(path: string, init?: RequestInit) {
  return embedWaivers.request(path, init);
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
});

describe("GET /:orgId/active", () => {
  it("returns the active waiver for the org", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: "w1",
      version: 2,
      name: "Liability Waiver",
      year: new Date().getFullYear(),
      content: { title: "t", sections: [] },
    });

    const res = await req("/org-1/active");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "w1", version: 2 });
  });

  it("404s when there is no active waiver", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/active");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_active_waiver");
  });

  it("401s when the camp key resolves to a different org", async () => {
    const res = await req("/org-2/active");
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("org_mismatch");
  });

  it("propagates auth errors", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, ip: null, error: "Invalid camp key", status: 401 });
    const res = await req("/org-1/active");
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts`
Expected: FAIL — cannot resolve `../waivers`.

- [ ] **Step 3: Create the router with the `active` route**

Create `services/api/src/routes/embed/waivers.ts`:

```ts
import type { NextRequest } from "next/server";

import { db } from "@playa-os/db/client";
import { documents } from "@playa-os/db/schema";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";

/**
 * Waiver embed surface (PLA-588, re-homed from the deleted root routes — see
 * docs/superpowers/specs/2026-06-04-waivers-embed-api-design.md). Mounted at
 * /api/embed/v1/waivers. CORS/OPTIONS handled by the global cors middleware in
 * index.ts. Auth via authenticateEmbedSubmissionRequest (X-Camp-Key + optional
 * PlayaOS Bearer); it only reads request.headers, so c.req.raw is passed.
 */
const embedWaivers = new Hono();

embedWaivers.get("/:orgId/active", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const year = new Date().getFullYear();
  const waiver = await db.query.documents.findFirst({
    where: and(
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      eq(documents.year, year),
    ),
    columns: { id: true, version: true, name: true, year: true, content: true },
  });

  if (!waiver) {
    return c.json({ error: "No active waiver", code: "no_active_waiver" }, 404);
  }
  return c.json(waiver, 200);
});

export { embedWaivers };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Mount the router in `index.ts`**

In `services/api/src/index.ts`, add the import next to the existing embed import (line ~9):

```ts
import { embedWaivers } from "./routes/embed/waivers";
```

And add the mount next to the existing embed mount (line ~85):

```ts
app.route("/api/embed/v1/waivers", embedWaivers);
```

- [ ] **Step 6: Commit**

```bash
git add services/api/src/routes/embed/waivers.ts services/api/src/routes/embed/__tests__/waivers.test.ts services/api/src/index.ts
git commit -m "feat(api): waiver embed route — GET active (PLA-588 re-home)"
```

---

## Task 2: `POST /sign` (verbatim port)

**Files:**
- Modify: `services/api/src/routes/embed/waivers.ts`
- Test: `services/api/src/routes/embed/__tests__/waivers.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `waivers.test.ts`:

```ts
describe("POST /sign", () => {
  const body = {
    waiverId: "11111111-1111-1111-1111-111111111111",
    applicationId: "22222222-2222-2222-2222-222222222222",
    signerName: "Jane Doe",
    signatureImageData: "data:image/png;base64,iVBORw0KGgo=",
  };

  function signReq(payload: unknown = body) {
    return req("/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  }

  beforeEach(() => {
    dbMock.query.documents.findFirst.mockResolvedValue({
      id: body.waiverId,
      orgId: "org-1",
      source: "generated",
      filePath: null,
      content: { title: "t", sections: [] },
    });
    dbMock.query.applications.findFirst.mockResolvedValue({ id: body.applicationId });
    dbMock.insert.mockReturnValue({
      values: () => ({ returning: () => Promise.resolve([{ id: "sig-1" }]) }),
    });
    dbMock.update.mockReturnValue({ set: () => ({ where: () => Promise.resolve() }) });
  });

  it("records the signature and returns 201", async () => {
    const { uploadFile } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(uploadFile).mockResolvedValue({ path: "org-1/sig-1.png" } as never);
    const { buildSignedPdf } = await import("@playa-os/portal-data/documents/signed-pdf");
    vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "org-1/w/sig-1.pdf" } as never);

    const res = await signReq();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ signatureId: "sig-1" });
  });

  it("400s on invalid body", async () => {
    const res = await signReq({ waiverId: "not-a-uuid" });
    expect(res.status).toBe(400);
  });

  it("404s when the waiver is missing", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await signReq();
    expect(res.status).toBe(404);
  });

  it("409s on duplicate signature", async () => {
    dbMock.insert.mockReturnValue({
      values: () => ({
        returning: () => Promise.reject(Object.assign(new Error("dup"), { code: "23505" })),
      }),
    });
    const res = await signReq();
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("already_signed");
  });

  it("still returns 201 when PDF generation fails (non-fatal)", async () => {
    const { uploadFile } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(uploadFile).mockResolvedValue({ path: "org-1/sig-1.png" } as never);
    const { buildSignedPdf } = await import("@playa-os/portal-data/documents/signed-pdf");
    vi.mocked(buildSignedPdf).mockRejectedValue(new Error("pdf boom"));

    const res = await signReq();
    expect(res.status).toBe(201);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts -t "POST /sign"`
Expected: FAIL — `/sign` route returns 404 (not registered).

- [ ] **Step 3: Add the `sign` route**

In `waivers.ts`, extend the imports:

```ts
import { db } from "@playa-os/db/client";
import { applications, documentSignatures, documents } from "@playa-os/db/schema";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { buildSignedPdf } from "@playa-os/portal-data/documents/signed-pdf";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { uploadFile } from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
```

Add above the router (module scope):

```ts
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

const signSchema = z.object({
  waiverId: z.string().uuid(),
  applicationId: z.string().uuid(),
  signerName: z.string().min(1, "signerName is required"),
  signatureImageData: z.string().regex(PNG_DATA_URL, "signatureImageData must be a base64 PNG data URL"),
});

function decodeDataUrl(dataUrl: string): Buffer {
  return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ""), "base64");
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code?: string }).code === "23505";
}
```

Add the route (after the `active` route, before `export`):

```ts
embedWaivers.post("/sign", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = signSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }
  const { waiverId, applicationId, signerName, signatureImageData } = parsed.data;

  const waiver = await db.query.documents.findFirst({
    columns: { id: true, orgId: true, source: true, filePath: true, content: true },
    where: and(
      eq(documents.id, waiverId),
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
    ),
  });
  if (!waiver) {
    return c.json({ error: "Waiver not found or inactive", code: "not_found" }, 404);
  }

  const application = await db.query.applications.findFirst({
    columns: { id: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, authResult.orgId)),
  });
  if (!application) {
    return c.json({ error: "Application not found", code: "not_found" }, 404);
  }

  const ipAddress = c.req.header("x-forwarded-for") ?? c.req.header("x-real-ip") ?? null;

  let inserted: { id: string };
  try {
    const [row] = await db
      .insert(documentSignatures)
      .values({
        documentId: waiverId,
        applicationId,
        userId: authResult.profileId ?? null,
        orgId: authResult.orgId,
        signerName,
        signatureType: "drawn",
        ipAddress,
      })
      .returning({ id: documentSignatures.id });
    inserted = row;
  } catch (e) {
    if (isUniqueViolation(e)) {
      return c.json({ error: "Already signed", code: "already_signed" }, 409);
    }
    logError(e, { action: "embed/waivers/sign/insert" });
    return c.json({ error: "Failed to record signature", code: "insert_failed" }, 500);
  }

  const sigPath = `${authResult.orgId}/${inserted.id}.png`;
  try {
    const { path } = await uploadFile("signature-images", sigPath, decodeDataUrl(signatureImageData), "image/png");
    await db.update(documentSignatures).set({ signatureImagePath: path }).where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/uploadSignature", extra: { sigId: inserted.id } });
  }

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
        signatureImagePath: sigPath,
      },
    });
    await db.update(documentSignatures).set({ signedPdfPath: pdfPath }).where(eq(documentSignatures.id, inserted.id));
  } catch (e) {
    logError(e, { action: "embed/waivers/sign/buildSignedPdf", extra: { sigId: inserted.id } });
  }

  return c.json({ signatureId: inserted.id }, 201);
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts`
Expected: PASS (active + sign suites).

- [ ] **Step 5: Commit**

```bash
git add services/api/src/routes/embed/waivers.ts services/api/src/routes/embed/__tests__/waivers.test.ts
git commit -m "feat(api): waiver embed route — POST sign (PLA-588 re-home)"
```

---

## Task 3: `GET /:orgId/status` (new — anchor-gated)

**Files:**
- Modify: `services/api/src/routes/embed/waivers.ts`
- Test: `services/api/src/routes/embed/__tests__/waivers.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `waivers.test.ts`:

```ts
describe("GET /:orgId/status", () => {
  beforeEach(() => {
    dbMock.query.documents.findFirst.mockResolvedValue({ id: "w1", version: 3 });
  });

  it("reports signed=true with signedAt when a matching signature exists", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({ id: "sig-1", signedAt: "2026-06-01T00:00:00Z" });
    const res = await req("/org-1/status?applicationId=app-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      waiverId: "w1",
      version: 3,
      signed: true,
      signedAt: "2026-06-01T00:00:00Z",
      signatureId: "sig-1",
    });
  });

  it("reports signed=false when no signature exists", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/status?applicationId=app-1");
    expect(await res.json()).toMatchObject({ signed: false, signatureId: null, signedAt: null });
  });

  it("400s when no anchor (applicationId or Bearer) is provided", async () => {
    const res = await req("/org-1/status");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_anchor");
  });

  it("404s when there is no active waiver", async () => {
    dbMock.query.documents.findFirst.mockResolvedValue(undefined);
    const res = await req("/org-1/status?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("no_active_waiver");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts -t "status"`
Expected: FAIL — route returns 404.

- [ ] **Step 3: Add the `status` route**

Add `documentSignatures` is already imported (Task 2). Add the route after `sign`:

```ts
embedWaivers.get("/:orgId/status", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const applicationId = c.req.query("applicationId") ?? null;
  if (!applicationId && !authResult.profileId) {
    return c.json({ error: "applicationId or Bearer token required", code: "missing_anchor" }, 400);
  }

  const year = new Date().getFullYear();
  const waiver = await db.query.documents.findFirst({
    where: and(
      eq(documents.orgId, authResult.orgId),
      eq(documents.documentType, "waiver"),
      eq(documents.isActive, true),
      eq(documents.year, year),
    ),
    columns: { id: true, version: true },
  });
  if (!waiver) {
    return c.json({ error: "No active waiver", code: "no_active_waiver" }, 404);
  }

  const anchor = applicationId
    ? eq(documentSignatures.applicationId, applicationId)
    : eq(documentSignatures.userId, authResult.profileId as string);

  const signature = await db.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.orgId, authResult.orgId),
      eq(documentSignatures.documentId, waiver.id),
      anchor,
    ),
    columns: { id: true, signedAt: true },
  });

  return c.json(
    {
      waiverId: waiver.id,
      version: waiver.version,
      signed: Boolean(signature),
      signedAt: signature?.signedAt ?? null,
      signatureId: signature?.id ?? null,
    },
    200,
  );
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts`
Expected: PASS (active + sign + status).

- [ ] **Step 5: Commit**

```bash
git add services/api/src/routes/embed/waivers.ts services/api/src/routes/embed/__tests__/waivers.test.ts
git commit -m "feat(api): waiver embed route — GET status (anchor-gated)"
```

---

## Task 4: `GET /:orgId/signatures/:signatureId/pdf` (new — anchor-gated, no enumeration)

**Files:**
- Modify: `services/api/src/routes/embed/waivers.ts`
- Test: `services/api/src/routes/embed/__tests__/waivers.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `waivers.test.ts`:

```ts
describe("GET /:orgId/signatures/:signatureId/pdf", () => {
  it("returns a signed url when the applicationId anchor matches", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "app-1",
      signedPdfPath: "org-1/w/sig-1.pdf",
    });
    const { getSignedDownloadUrl } = await import("@playa-os/portal-infra/storage/client");
    vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/url");

    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://signed.example/url" });
  });

  it("404s (no enumeration) when the anchor does not match", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "someone-else",
      signedPdfPath: "org-1/w/sig-1.pdf",
    });
    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("not_found");
  });

  it("404s with pdf_not_ready when no PDF path is stored", async () => {
    dbMock.query.documentSignatures.findFirst.mockResolvedValue({
      id: "sig-1",
      userId: null,
      applicationId: "app-1",
      signedPdfPath: null,
    });
    const res = await req("/org-1/signatures/sig-1/pdf?applicationId=app-1");
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe("pdf_not_ready");
  });

  it("400s when no anchor is provided", async () => {
    const res = await req("/org-1/signatures/sig-1/pdf");
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_anchor");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts -t "pdf"`
Expected: FAIL — route returns 404 with no `code` or wrong shape.

- [ ] **Step 3: Add the `pdf` route**

Extend the storage import in `waivers.ts`:

```ts
import { getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";
```

Add the route after `status`:

```ts
embedWaivers.get("/:orgId/signatures/:signatureId/pdf", async (c) => {
  const authResult = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (authResult.error !== null) {
    return c.json({ error: authResult.error, code: "auth" }, authResult.status);
  }
  if (c.req.param("orgId") !== authResult.orgId) {
    return c.json({ error: "Camp key does not match requested org", code: "org_mismatch" }, 401);
  }

  const applicationId = c.req.query("applicationId") ?? null;
  if (!applicationId && !authResult.profileId) {
    return c.json({ error: "applicationId or Bearer token required", code: "missing_anchor" }, 400);
  }

  const signatureId = c.req.param("signatureId");
  const signature = await db.query.documentSignatures.findFirst({
    where: and(eq(documentSignatures.id, signatureId), eq(documentSignatures.orgId, authResult.orgId)),
    columns: { id: true, userId: true, applicationId: true, signedPdfPath: true },
  });

  const ownsByApplication = applicationId !== null && signature?.applicationId === applicationId;
  const ownsByMember = authResult.profileId !== null && signature?.userId === authResult.profileId;
  if (!signature || (!ownsByApplication && !ownsByMember)) {
    return c.json({ error: "Not found", code: "not_found" }, 404);
  }

  if (!signature.signedPdfPath) {
    return c.json({ error: "PDF not ready", code: "pdf_not_ready" }, 404);
  }

  const url = await getSignedDownloadUrl("signed-pdfs", signature.signedPdfPath, 3600);
  return c.json({ url }, 200);
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run services/api/src/routes/embed/__tests__/waivers.test.ts`
Expected: PASS (all four suites).

- [ ] **Step 5: Commit**

```bash
git add services/api/src/routes/embed/waivers.ts services/api/src/routes/embed/__tests__/waivers.test.ts
git commit -m "feat(api): waiver embed route — GET signed PDF (anchor-gated)"
```

---

## Task 5: api-client `status` + `signedPdf` methods + `WaiverStatus` type

**Files:**
- Modify: `packages/api-client/src/types.ts`
- Modify: `packages/api-client/src/client.ts`
- Modify: `packages/api-client/src/index.ts`
- Test: `packages/api-client/src/client.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `packages/api-client/src/client.test.ts` (inside the top-level `describe("PlayaOSClient", …)`):

```ts
describe("waivers.status + signedPdf (embed)", () => {
  it("calls status with X-Camp-Key and applicationId query", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ waiverId: "w1", version: 1, signed: true, signedAt: "x", signatureId: "s1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
    const out = await c.waivers.status("org-1", { applicationId: "app-1" });

    expect(out.signed).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/waivers/org-1/status?applicationId=app-1");
    expect((init.headers as Record<string, string>)["X-Camp-Key"]).toBe("pk_live_test");
  });

  it("calls signedPdf with the signatureId in the path and Bearer when given", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ url: "https://signed/url" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const c = createClient({ baseUrl: "https://x/", apiKey: "pk_live_test" });
    const out = await c.waivers.signedPdf("org-1", "sig-1", { accessToken: "jwt-1" });

    expect(out.url).toBe("https://signed/url");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x/api/embed/v1/waivers/org-1/signatures/sig-1/pdf");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-1");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/api-client/src/client.test.ts -t "waivers.status"`
Expected: FAIL — `c.waivers.status` is not a function.

- [ ] **Step 3: Add the `WaiverStatus` type**

In `packages/api-client/src/types.ts`, after the `Waiver` interface, add:

```ts
export interface WaiverStatus {
  waiverId: string;
  version: number;
  signed: boolean;
  signedAt: string | null;
  signatureId: string | null;
}
```

- [ ] **Step 4: Add the `getEmbedAuthed` helper**

In `packages/api-client/src/client.ts`, after the `getEmbed` function, add:

```ts
async function getEmbedAuthed<T>(
  url: string,
  campKey: string,
  opts?: { accessToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = { "X-Camp-Key": campKey };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(url, { headers, signal: opts?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}
```

- [ ] **Step 5: Add the two methods + import the type**

In `client.ts`, add `WaiverStatus` to the existing type import from `./types.js` (the same import group that already brings in `Waiver`, `WaiverSignPayload`, `WaiverSignResponse`).

Then extend the `waivers` object (after `sign`):

```ts
    /** Has this applicant/member signed the active waiver? Anchor: applicationId query or Bearer accessToken. */
    status: (
      orgId: string,
      opts?: { applicationId?: string; accessToken?: string; signal?: AbortSignal },
    ): Promise<WaiverStatus> => {
      const query = opts?.applicationId ? `?applicationId=${encodeURIComponent(opts.applicationId)}` : "";
      return getEmbedAuthed(buildEmbedUrl(this.embedBaseUrl, `/waivers/${orgId}/status${query}`), this.apiKey, opts);
    },

    /** Get a short-lived download URL for a completed signature's PDF. Anchor: applicationId query or Bearer. */
    signedPdf: (
      orgId: string,
      signatureId: string,
      opts?: { applicationId?: string; accessToken?: string; signal?: AbortSignal },
    ): Promise<{ url: string }> => {
      const query = opts?.applicationId ? `?applicationId=${encodeURIComponent(opts.applicationId)}` : "";
      return getEmbedAuthed(
        buildEmbedUrl(this.embedBaseUrl, `/waivers/${orgId}/signatures/${encodeURIComponent(signatureId)}/pdf${query}`),
        this.apiKey,
        opts,
      );
    },
```

- [ ] **Step 6: Export `WaiverStatus`**

In `packages/api-client/src/index.ts`, add `WaiverStatus` to the `export type { … } from "./types.js";` list (alphabetically near the other `Waiver*` types).

- [ ] **Step 7: Run test to verify it passes**

Run: `npx vitest run packages/api-client/src/client.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/api-client/src/types.ts packages/api-client/src/client.ts packages/api-client/src/index.ts packages/api-client/src/client.test.ts
git commit -m "feat(api-client): waivers.status + waivers.signedPdf methods + WaiverStatus type"
```

---

## Task 6: Full verification

**Files:** none (verification only)

- [ ] **Step 1: Run the full affected test suites**

Run: `npx vitest run services/api/src/routes/embed packages/api-client/src/client.test.ts`
Expected: PASS (all waiver embed + api-client tests).

- [ ] **Step 2: Typecheck both packages**

Run: `pnpm --filter @playa-os/api run build && pnpm --filter @playaos/api-client run build`
Expected: both succeed (no TS errors). The api-client build confirms the new type/method/export resolve.

- [ ] **Step 3: Lint the changed files**

Run: `npx biome check services/api/src/routes/embed/waivers.ts services/api/src/routes/embed/__tests__/waivers.test.ts services/api/src/index.ts packages/api-client/src/client.ts packages/api-client/src/types.ts packages/api-client/src/index.ts packages/api-client/src/client.test.ts`
Expected: no errors (run `npx biome check --write` on the same paths if formatting fixes are needed, then re-run).

- [ ] **Step 4: Confirm the route is wired**

Run: `grep -n "embed/v1/waivers" services/api/src/index.ts`
Expected: one line mounting `embedWaivers` at `/api/embed/v1/waivers`.

- [ ] **Step 5: Commit any lint fixups**

```bash
git add -A
git commit -m "chore(api): lint fixups for waiver embed route" || echo "nothing to commit"
```

---

## Post-implementation (out of scope for this plan)

- **PLA-699:** version-bump + publish `@playaos/api-client` so consumers (BRC) get the waiver methods. Separate release task.
- **BRC-20:** build `/member/waivers` once the published client is available.
