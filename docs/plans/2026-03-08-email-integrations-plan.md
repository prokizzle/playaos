# Email Integrations Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a multi-tenant email provider abstraction with encrypted per-org credentials, plan-gated sending, and a platform console integrations UI.

**Architecture:** New `org_integrations` table stores encrypted provider credentials per org (or platform scope). An `EmailProvider` interface abstracts over Resend and SMTP (nodemailer). `getEmailProvider(orgId)` resolves the right provider with plan gating and fallback logic. Platform console pages let org owners and PlayaOS operators configure email providers.

**Tech Stack:** Drizzle ORM, Resend SDK, nodemailer, AES-256-GCM encryption, Next.js Server Components + Server Actions, Vitest, DaisyUI

**Design doc:** `docs/plans/2026-03-08-email-integrations-design.md`

---

### Task 1: Database Migration — `org_integrations` table

**Files:**
- Create: `migrations/010-org-integrations.sql`
- Modify: `src/lib/drizzle/schema/schema.ts` (after `pnpm db:pull`)

**Step 1: Write the migration SQL**

```sql
-- migrations/010-org-integrations.sql
CREATE TABLE IF NOT EXISTS org_integrations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID REFERENCES organizations(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL DEFAULT 'org',
  provider    TEXT NOT NULL,
  credentials JSONB NOT NULL DEFAULT '{}',
  metadata    JSONB NOT NULL DEFAULT '{}',
  is_active   BOOLEAN NOT NULL DEFAULT false,
  verified_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One config per provider per org (platform rows have org_id = NULL)
CREATE UNIQUE INDEX IF NOT EXISTS org_integrations_org_provider_key
  ON org_integrations (COALESCE(org_id, '00000000-0000-0000-0000-000000000000'), provider);

-- Fast lookup by org
CREATE INDEX IF NOT EXISTS idx_org_integrations_org_id ON org_integrations(org_id);
```

Note: The unique index uses `COALESCE` because PostgreSQL unique indexes treat NULLs as distinct. This ensures only one platform-scoped row per provider.

**Step 2: Apply the migration**

Run: `psql "$DATABASE_URL" -f migrations/010-org-integrations.sql`
Expected: `CREATE TABLE`, `CREATE INDEX` x2

**Step 3: Pull schema into Drizzle**

Run: `pnpm db:pull`
Expected: `schema.ts` updated with `orgIntegrations` table

**Step 4: Post-pull fixes**

After `db:pull`, check `schema.ts` for:
1. Replace any `unknown()` columns with proper types
2. Fix any `.default(')` → `.default('')`
3. Verify `orgIntegrations` table has correct types for `credentials` and `metadata` (should be `jsonb`)

**Step 5: Commit**

```bash
git add migrations/010-org-integrations.sql src/lib/drizzle/schema/schema.ts
git commit -m "feat(db): add org_integrations table for email provider credentials"
```

---

### Task 2: Encryption Utility

**Files:**
- Create: `src/lib/crypto/integration.ts`
- Test: `src/lib/crypto/integration.test.ts`

**Step 1: Write the failing test**

```ts
// src/lib/crypto/integration.test.ts
import { describe, expect, it, vi } from "vitest";

// Mock the env var before importing
vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "a]b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"); // 32 chars

import { decryptCredentials, encryptCredentials } from "./integration";

describe("integration encryption", () => {
  it("round-trips an object through encrypt/decrypt", () => {
    const original = { apiKey: "re_test_123", secret: "s3cret" };
    const encrypted = encryptCredentials(original);

    // Encrypted string should not contain the original values
    expect(encrypted).not.toContain("re_test_123");
    expect(encrypted).not.toContain("s3cret");

    const decrypted = decryptCredentials(encrypted);
    expect(decrypted).toEqual(original);
  });

  it("produces different ciphertexts for the same input (random IV)", () => {
    const original = { apiKey: "re_test_123" };
    const a = encryptCredentials(original);
    const b = encryptCredentials(original);
    expect(a).not.toEqual(b);
  });

  it("throws on tampered ciphertext", () => {
    const encrypted = encryptCredentials({ key: "value" });
    const tampered = encrypted.slice(0, -4) + "XXXX";
    expect(() => decryptCredentials(tampered)).toThrow();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/crypto/integration.test.ts`
Expected: FAIL with "Cannot find module './integration'"

**Step 3: Write minimal implementation**

```ts
// src/lib/crypto/integration.ts
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const TAG_LENGTH = 16;

function getKey(): Buffer {
  const key = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (!key) throw new Error("INTEGRATION_ENCRYPTION_KEY is not set");
  return Buffer.from(key, "utf-8").subarray(0, 32);
}

export function encryptCredentials(data: Record<string, unknown>): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: base64(iv + tag + ciphertext)
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptCredentials(encoded: string): Record<string, unknown> {
  const buf = Buffer.from(encoded, "base64");
  const iv = buf.subarray(0, IV_LENGTH);
  const tag = buf.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString("utf-8"));
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/crypto/integration.test.ts`
Expected: PASS (3 tests)

**Step 5: Commit**

```bash
git add src/lib/crypto/integration.ts src/lib/crypto/integration.test.ts
git commit -m "feat(crypto): add AES-256-GCM encrypt/decrypt for integration credentials"
```

---

### Task 3: EmailProvider Interface & ResendProvider

**Files:**
- Create: `src/lib/email/providers/types.ts`
- Create: `src/lib/email/providers/resend.ts`
- Test: `src/lib/email/providers/resend.test.ts`

**Step 1: Write the provider interface**

```ts
// src/lib/email/providers/types.ts
import type { EmailAttachment } from "@/lib/email/client";

export interface SendEmailParams {
  from: string;
  to: string;
  subject: string;
  react: React.ReactElement;
  replyTo?: string;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  id?: string;
}

export interface EmailProvider {
  readonly name: string;
  sendEmail(params: SendEmailParams): Promise<SendEmailResult>;
}
```

**Step 2: Write the failing test for ResendProvider**

```ts
// src/lib/email/providers/resend.test.ts
import { describe, expect, it, vi } from "vitest";

const { mockResendSend } = vi.hoisted(() => ({
  mockResendSend: vi.fn(),
}));

vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({
    emails: { send: mockResendSend },
  })),
}));

vi.mock("@/lib/email/resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

import { ResendProvider } from "./resend";

describe("ResendProvider", () => {
  it("sends email via Resend SDK", async () => {
    mockResendSend.mockResolvedValue({ data: { id: "resend-1" }, error: null });

    const provider = new ResendProvider("re_test_key");
    const result = await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    expect(result).toEqual({ id: "resend-1" });
    expect(mockResendSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
      }),
    );
  });

  it("throws when Resend returns error", async () => {
    mockResendSend.mockResolvedValue({ data: null, error: { message: "Invalid key" } });

    const provider = new ResendProvider("re_bad_key");
    await expect(
      provider.sendEmail({
        from: "x <x@x.com>",
        to: "y@y.com",
        subject: "S",
        react: {} as React.ReactElement,
      }),
    ).rejects.toThrow("Invalid key");
  });

  it("exposes provider name", () => {
    const provider = new ResendProvider("re_test");
    expect(provider.name).toBe("resend");
  });
});
```

**Step 3: Run test to verify it fails**

Run: `pnpm test -- src/lib/email/providers/resend.test.ts`
Expected: FAIL with "Cannot find module './resend'"

**Step 4: Write minimal implementation**

```ts
// src/lib/email/providers/resend.ts
import { Resend } from "resend";

import { enqueueResend } from "@/lib/email/resend-client";

import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

export class ResendProvider implements EmailProvider {
  readonly name = "resend";
  private client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const { data, error } = await enqueueResend(() =>
      this.client.emails.send({
        from: params.from,
        to: params.to,
        subject: params.subject,
        react: params.react,
        ...(params.replyTo && { reply_to: params.replyTo }),
        ...(params.attachments && { attachments: params.attachments }),
      }),
    );

    if (error) throw new Error(error.message);
    return { id: data?.id };
  }
}
```

**Step 5: Run test to verify it passes**

Run: `pnpm test -- src/lib/email/providers/resend.test.ts`
Expected: PASS (3 tests)

**Step 6: Commit**

```bash
git add src/lib/email/providers/types.ts src/lib/email/providers/resend.ts src/lib/email/providers/resend.test.ts
git commit -m "feat(email): add EmailProvider interface and ResendProvider"
```

---

### Task 4: SmtpProvider

**Files:**
- Create: `src/lib/email/providers/smtp.ts`
- Test: `src/lib/email/providers/smtp.test.ts`

**Step 1: Install nodemailer**

Run: `pnpm add nodemailer && pnpm add -D @types/nodemailer`

**Step 2: Write the failing test**

```ts
// src/lib/email/providers/smtp.test.ts
import { describe, expect, it, vi } from "vitest";

const { mockSendMail } = vi.hoisted(() => ({
  mockSendMail: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({ sendMail: mockSendMail }),
  },
}));

// Mock react-dom/server for rendering React to HTML
vi.mock("react-dom/server", () => ({
  renderToStaticMarkup: vi.fn().mockReturnValue("<div>Hello</div>"),
}));

import { SmtpProvider } from "./smtp";

describe("SmtpProvider", () => {
  it("sends email via SMTP transport", async () => {
    mockSendMail.mockResolvedValue({ messageId: "smtp-1" });

    const provider = new SmtpProvider({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "user",
      pass: "pass",
    });

    const result = await provider.sendEmail({
      from: "Camp <noreply@camp.com>",
      to: "user@example.com",
      subject: "Welcome",
      react: {} as React.ReactElement,
    });

    expect(result).toEqual({ id: "smtp-1" });
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Camp <noreply@camp.com>",
        to: "user@example.com",
        subject: "Welcome",
        html: "<div>Hello</div>",
      }),
    );
  });

  it("exposes provider name", () => {
    const provider = new SmtpProvider({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "u",
      pass: "p",
    });
    expect(provider.name).toBe("smtp");
  });
});
```

**Step 3: Run test to verify it fails**

Run: `pnpm test -- src/lib/email/providers/smtp.test.ts`
Expected: FAIL with "Cannot find module './smtp'"

**Step 4: Write minimal implementation**

```ts
// src/lib/email/providers/smtp.ts
import nodemailer from "nodemailer";
import { renderToStaticMarkup } from "react-dom/server";

import type { EmailProvider, SendEmailParams, SendEmailResult } from "./types";

export interface SmtpCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export class SmtpProvider implements EmailProvider {
  readonly name = "smtp";
  private transport: nodemailer.Transporter;

  constructor(creds: SmtpCredentials) {
    this.transport = nodemailer.createTransport({
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      auth: { user: creds.user, pass: creds.pass },
    });
  }

  async sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
    const html = renderToStaticMarkup(params.react);
    const result = await this.transport.sendMail({
      from: params.from,
      to: params.to,
      subject: params.subject,
      html,
      ...(params.replyTo && { replyTo: params.replyTo }),
      ...(params.attachments && {
        attachments: params.attachments.map((a) => ({
          filename: a.filename,
          content: a.content,
          ...(a.contentType && { contentType: a.contentType }),
        })),
      }),
    });
    return { id: result.messageId };
  }
}
```

**Step 5: Run test to verify it passes**

Run: `pnpm test -- src/lib/email/providers/smtp.test.ts`
Expected: PASS (2 tests)

**Step 6: Commit**

```bash
git add src/lib/email/providers/smtp.ts src/lib/email/providers/smtp.test.ts package.json pnpm-lock.yaml
git commit -m "feat(email): add SmtpProvider with nodemailer"
```

---

### Task 5: Provider Resolution — `getEmailProvider()`

**Files:**
- Create: `src/lib/email/providers/resolve.ts`
- Test: `src/lib/email/providers/resolve.test.ts`

This is the core routing logic. It resolves the correct provider based on org plan, integration config, and fallback rules.

**Step 1: Write the failing test**

```ts
// src/lib/email/providers/resolve.test.ts
import { describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockOrgFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockOrgFindFirst: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      orgIntegrations: { findFirst: mockFindFirst },
      organizations: { findFirst: mockOrgFindFirst },
    },
  },
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  orgIntegrations: {},
  organizations: {},
}));

vi.mock("@/lib/crypto/integration", () => ({
  decryptCredentials: vi.fn().mockReturnValue({ apiKey: "re_decrypted" }),
}));

vi.mock("resend", () => ({
  Resend: vi.fn().mockImplementation(() => ({ emails: { send: vi.fn() } })),
}));

vi.mock("@/lib/email/resend-client", () => ({
  enqueueResend: <T>(fn: () => Promise<T>) => fn(),
}));

vi.stubEnv("RESEND_API_KEY", "re_fallback_key");

import { getEmailProvider } from "./resolve";

describe("getEmailProvider", () => {
  it("returns platform provider when orgId is null and a platform row exists", async () => {
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentials: "encrypted_blob",
      isActive: true,
    });

    const provider = await getEmailProvider(null);
    expect(provider.name).toBe("resend");
  });

  it("falls back to env-var Resend when no platform row exists", async () => {
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider(null);
    expect(provider.name).toBe("resend");
  });

  it("throws PlanLimitError for free org", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "free" });

    await expect(getEmailProvider("org-1")).rejects.toThrow(/plan/i);
  });

  it("returns org-configured provider for paid org", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue({
      provider: "resend",
      credentials: "encrypted_blob",
      isActive: true,
    });

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });

  it("falls back to env-var Resend for paid org with no integration", async () => {
    mockOrgFindFirst.mockResolvedValue({ plan: "camp" });
    mockFindFirst.mockResolvedValue(null);

    const provider = await getEmailProvider("org-1");
    expect(provider.name).toBe("resend");
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/email/providers/resolve.test.ts`
Expected: FAIL with "Cannot find module './resolve'"

**Step 3: Write minimal implementation**

```ts
// src/lib/email/providers/resolve.ts
import { and, eq, isNull } from "drizzle-orm";

import { PLANS } from "@/config/plans";
import { decryptCredentials } from "@/lib/crypto/integration";
import { db } from "@/lib/drizzle";
import { orgIntegrations, organizations } from "@/lib/drizzle/schema/schema";
import { PlanLimitError } from "@/lib/errors/errors";

import { ResendProvider } from "./resend";
import { SmtpProvider } from "./smtp";
import type { EmailProvider } from "./types";

/**
 * Resolve the email provider for a given org.
 *
 * - `null` → platform scope (PlayaOS operator emails)
 * - `string` → org scope (member-facing emails, plan-gated)
 */
export async function getEmailProvider(orgId: string | null): Promise<EmailProvider> {
  // Platform scope
  if (orgId === null) {
    return resolvePlatformProvider();
  }

  // Org scope — check plan first
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { plan: true },
  });

  const planId = org?.plan ?? "free";
  const plan = PLANS[planId] ?? PLANS.free;

  if (planId === "free") {
    throw new PlanLimitError({
      limitName: "email",
      currentCount: 0,
      maxAllowed: 0,
      planName: plan.name,
    });
  }

  // Look for org-configured provider
  const integration = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.isActive, true)),
  });

  if (integration) {
    return instantiateProvider(integration.provider, integration.credentials);
  }

  // Fallback: PlayaOS Resend with env key
  return getFallbackResend();
}

async function resolvePlatformProvider(): Promise<EmailProvider> {
  const integration = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.scope, "platform"), eq(orgIntegrations.isActive, true)),
  });

  if (integration) {
    return instantiateProvider(integration.provider, integration.credentials);
  }

  // Bootstrap fallback: use env var
  return getFallbackResend();
}

function instantiateProvider(provider: string, encryptedCredentials: unknown): EmailProvider {
  const creds = decryptCredentials(encryptedCredentials as string);

  switch (provider) {
    case "resend":
      return new ResendProvider(creds.apiKey as string);
    case "smtp":
      return new SmtpProvider(creds as any);
    default:
      throw new Error(`Unknown email provider: ${provider}`);
  }
}

function getFallbackResend(): ResendProvider {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY environment variable is not set");
  return new ResendProvider(key);
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/email/providers/resolve.test.ts`
Expected: PASS (5 tests)

**Step 5: Commit**

```bash
git add src/lib/email/providers/resolve.ts src/lib/email/providers/resolve.test.ts
git commit -m "feat(email): add getEmailProvider() with plan gating and fallback"
```

---

### Task 6: Add `email` to Plan Limit Nouns

**Files:**
- Modify: `src/lib/gates/plan-limit-nouns.ts`

**Step 1: Add the noun entry**

In `src/lib/gates/plan-limit-nouns.ts`, add to `PLAN_LIMIT_NOUNS`:

```ts
email: { singular: "email integration", plural: "email integrations" },
```

**Step 2: Commit**

```bash
git add src/lib/gates/plan-limit-nouns.ts
git commit -m "feat(gates): add email plan limit noun"
```

---

### Task 7: Refactor `sendEmail` to use provider abstraction

**Files:**
- Modify: `src/lib/email/client.ts`
- Modify: `src/lib/email/client.test.ts`

This is the integration step. The existing `sendEmail()` and `sendBulkEmails()` functions gain an optional `orgId` param and delegate to `getEmailProvider()`.

**Step 1: Update existing tests to pass orgId**

In `src/lib/email/client.test.ts`, update the mock setup:

```ts
// Replace the resend-client mock with providers mock
const { mockSendEmail } = vi.hoisted(() => ({
  mockSendEmail: vi.fn(),
}));

vi.mock("@/lib/email/providers/resolve", () => ({
  getEmailProvider: vi.fn().mockResolvedValue({
    name: "resend",
    sendEmail: mockSendEmail,
  }),
}));
```

Update test cases to use `mockSendEmail` instead of `mockResendSend`, and verify `orgId` is being passed through. Keep existing test structure but adjust assertions to match the new flow.

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/lib/email/client.test.ts`
Expected: FAIL (tests reference old mock structure)

**Step 3: Update `sendEmail` implementation**

Modify `src/lib/email/client.ts`:

- Add `orgId?: string` to `SendEmailOptions`
- Replace direct `getResend()` + `enqueueResend()` calls with `getEmailProvider(orgId ?? null)`
- Call `provider.sendEmail()` with the params
- Keep the email logging and error handling
- Keep the template override logic (Resend-specific — only applies when provider is ResendProvider)

Key changes in `sendEmail()`:
```ts
import { getEmailProvider } from "./providers/resolve";

// In SendEmailOptions, add:
orgId?: string;

// In sendEmail() body, replace direct Resend calls:
const provider = await getEmailProvider(orgId ?? null);
const { id } = await provider.sendEmail({
  from: `${getFromName()} <${getFromEmail()}>`,
  to,
  subject,
  react,
  replyTo,
  attachments,
});
```

Note: Template overrides (Resend-specific) should remain Resend-only. Check `provider.name === "resend"` before using template sending path, or extract template logic into the ResendProvider itself. For now, the simplest approach: if a template override is active and the provider is not Resend, fall back to React rendering (the non-template path).

**Step 4: Add `orgId` to `sendBulkEmails` signature**

```ts
export async function sendBulkEmails(
  emails: Array<{...}>,
  emailType: EmailType,
  broadcastId?: string,
  orgId?: string,  // new
) {
```

Pass `orgId` through to each `sendEmail()` call.

**Step 5: Run tests to verify they pass**

Run: `pnpm test -- src/lib/email/client.test.ts`
Expected: PASS

**Step 6: Commit**

```bash
git add src/lib/email/client.ts src/lib/email/client.test.ts
git commit -m "refactor(email): route sendEmail through provider abstraction"
```

---

### Task 8: Update Call Sites to Pass `orgId`

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts`
- Modify: `src/app/api/booking/[slug]/route.ts`
- Modify: `src/app/api/booking/[slug]/[bookingId]/cancel/route.ts`
- Modify: `src/app/(public)/apply/actions.ts`
- Modify: `src/lib/webhooks/givebutter.ts`

Each file already has access to `orgId` from `requireOrgContext()` or similar. Add `orgId` to the `sendEmail()` call.

**Step 1: For each file, find the `sendEmail()` call and add `orgId`**

Pattern for portal actions (already have `orgId` from `requireOrgContext()`):
```ts
// Before
await sendEmail({ to, subject, react, emailType: "..." });
// After
await sendEmail({ to, subject, react, emailType: "...", orgId });
```

For public routes (apply actions) and webhooks (givebutter), they use `getDefaultOrgId()` — pass that value as `orgId`:
```ts
const orgId = await getDefaultOrgId();
await sendEmail({ to, subject, react, emailType: "...", orgId });
```

**Step 2: Verify no call sites are missed**

Run: `grep -rn "sendEmail(" src/ --include="*.ts" | grep -v "test\|node_modules\|providers\|client.ts"`

All results should now include `orgId`.

**Step 3: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

**Step 4: Commit**

```bash
git add src/app/(portal)/admin/applications/actions.ts src/app/api/booking/ src/app/(public)/apply/actions.ts src/lib/webhooks/givebutter.ts
git commit -m "refactor(email): pass orgId to all sendEmail call sites"
```

---

### Task 9: Integration CRUD Server Actions

**Files:**
- Create: `src/app/(platform)/orgs/[orgId]/integrations/actions.ts`

Server actions for creating, updating, and deleting org integrations. These are called from the platform console UI.

**Step 1: Write the server actions**

```ts
// src/app/(platform)/orgs/[orgId]/integrations/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { encryptCredentials } from "@/lib/crypto/integration";
import { db } from "@/lib/drizzle";
import { orgIntegrations, organizations } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { getResend } from "@/lib/email/resend-client";

// --- Schemas ---

const resendSchema = z.object({
  provider: z.literal("resend"),
  apiKey: z.string().min(1, "API key is required").startsWith("re_", "Must be a valid Resend API key"),
});

const smtpSchema = z.object({
  provider: z.literal("smtp"),
  host: z.string().min(1, "Host is required"),
  port: z.coerce.number().int().positive(),
  secure: z.coerce.boolean().default(false),
  user: z.string().min(1, "Username is required"),
  pass: z.string().min(1, "Password is required"),
});

const resendDomainSchema = z.object({
  domain: z.string().min(1, "Domain is required").regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Invalid domain"),
});

// --- Auth helper ---

async function requireOrgOwner(orgId: string) {
  const { userId } = await auth();
  if (!userId) redirect("/login");

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { ownerClerkUserId: true },
  });

  if (!org || org.ownerClerkUserId !== userId) {
    throw new Error("Not authorized");
  }

  return { userId };
}

// --- Actions ---

export async function saveResendIntegration(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);
  const parsed = resendSchema.safeParse({
    provider: "resend",
    apiKey: formData.get("apiKey"),
  });
  if (!parsed.success) return { error: parsed.error.errors[0].message };

  const encrypted = encryptCredentials({ apiKey: parsed.data.apiKey });

  await db
    .insert(orgIntegrations)
    .values({
      orgId,
      scope: "org",
      provider: "resend",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [orgIntegrations.orgId, orgIntegrations.provider],
      set: { credentials: encrypted, isActive: true, verifiedAt: new Date(), updatedAt: new Date() },
    });

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function saveSmtpIntegration(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);
  const parsed = smtpSchema.safeParse({
    provider: "smtp",
    host: formData.get("host"),
    port: formData.get("port"),
    secure: formData.get("secure"),
    user: formData.get("user"),
    pass: formData.get("pass"),
  });
  if (!parsed.success) return { error: parsed.error.errors[0].message };

  const { provider, ...creds } = parsed.data;
  const encrypted = encryptCredentials(creds);

  await db
    .insert(orgIntegrations)
    .values({
      orgId,
      scope: "org",
      provider: "smtp",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [orgIntegrations.orgId, orgIntegrations.provider],
      set: { credentials: encrypted, isActive: true, verifiedAt: new Date(), updatedAt: new Date() },
    });

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function registerResendDomain(orgId: string, formData: FormData) {
  await requireOrgOwner(orgId);
  const parsed = resendDomainSchema.safeParse({ domain: formData.get("domain") });
  if (!parsed.success) return { error: parsed.error.errors[0].message };

  try {
    const resend = getResend(); // PlayaOS master key
    const { data, error } = await resend.domains.create({ name: parsed.data.domain });

    if (error) return { error: error.message };

    await db
      .insert(orgIntegrations)
      .values({
        orgId,
        scope: "org",
        provider: "resend",
        credentials: encryptCredentials({}), // no org-specific key — uses PlayaOS key
        metadata: {
          resendDomainId: data?.id,
          verificationStatus: "pending",
          dnsRecords: data?.records ?? [],
          domainName: parsed.data.domain,
        },
        isActive: false,
      })
      .onConflictDoUpdate({
        target: [orgIntegrations.orgId, orgIntegrations.provider],
        set: {
          metadata: {
            resendDomainId: data?.id,
            verificationStatus: "pending",
            dnsRecords: data?.records ?? [],
            domainName: parsed.data.domain,
          },
          isActive: false,
          updatedAt: new Date(),
        },
      });

    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, dnsRecords: data?.records };
  } catch (err) {
    logError(err, { action: "registerResendDomain", extra: { orgId } });
    return { error: "Failed to register domain" };
  }
}

export async function verifyResendDomain(orgId: string) {
  await requireOrgOwner(orgId);

  const integration = await db.query.orgIntegrations.findFirst({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "resend")),
  });

  if (!integration) return { error: "No Resend integration found" };

  const metadata = integration.metadata as Record<string, unknown>;
  const domainId = metadata?.resendDomainId as string;
  if (!domainId) return { error: "No domain registered" };

  try {
    const resend = getResend();
    const { data, error } = await resend.domains.verify(domainId);

    if (error) return { error: error.message };

    const verified = data?.status === "verified";

    await db
      .update(orgIntegrations)
      .set({
        isActive: verified,
        verifiedAt: verified ? new Date() : null,
        metadata: { ...metadata, verificationStatus: verified ? "verified" : "pending" },
        updatedAt: new Date(),
      })
      .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, "resend")));

    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, verified };
  } catch (err) {
    logError(err, { action: "verifyResendDomain", extra: { orgId } });
    return { error: "Verification check failed" };
  }
}

export async function disconnectIntegration(orgId: string, provider: string) {
  await requireOrgOwner(orgId);

  await db
    .delete(orgIntegrations)
    .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.provider, provider)));

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}
```

**Step 2: Commit**

```bash
git add src/app/\(platform\)/orgs/\[orgId\]/integrations/actions.ts
git commit -m "feat(integrations): add CRUD server actions for email providers"
```

---

### Task 10: Org Integrations Page (Platform Console)

**Files:**
- Create: `src/app/(platform)/orgs/[orgId]/integrations/page.tsx`

**Step 1: Write the page**

```tsx
// src/app/(platform)/orgs/[orgId]/integrations/page.tsx
import { notFound, redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { Check, Mail, Server, X } from "lucide-react";

import { PLANS } from "@/config/plans";
import { db } from "@/lib/drizzle";
import { orgIntegrations, organizations } from "@/lib/drizzle/schema/schema";

import {
  disconnectIntegration,
  registerResendDomain,
  saveResendIntegration,
  saveSmtpIntegration,
  verifyResendDomain,
} from "./actions";

export default async function OrgIntegrationsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect("/login");

  const { orgId } = await params;

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
  });

  if (!org || org.ownerClerkUserId !== userId) notFound();

  const planId = org.plan ?? "free";
  const plan = PLANS[planId] ?? PLANS.free;
  const isFree = planId === "free";

  // Load existing integrations
  const integrations = await db.query.orgIntegrations.findMany({
    where: and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.scope, "org")),
  });

  const resendIntegration = integrations.find((i) => i.provider === "resend");
  const smtpIntegration = integrations.find((i) => i.provider === "smtp");
  const resendMetadata = (resendIntegration?.metadata ?? {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-2 font-bold text-3xl">Integrations — {org.name}</h1>
      <p className="mb-8 text-base-content/60">Configure email sending for your camp</p>

      {isFree && (
        <div className="alert alert-warning mb-8">
          <span>
            Email integrations require a paid plan.{" "}
            <a href="/billing" className="link">
              Upgrade to Camp or Network
            </a>{" "}
            to send automated emails.
          </span>
        </div>
      )}

      <h2 className="mb-4 font-semibold text-xl">Email Providers</h2>
      <p className="mb-6 text-base-content/60 text-sm">
        Connect your own email service or use PlayaOS&apos;s shared sending. Only one provider can be active at a time.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Resend Card */}
        <div className={`card bg-base-100 shadow-sm ${isFree ? "opacity-50" : ""}`}>
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5" />
              <h3 className="card-title text-lg">Resend</h3>
              {resendIntegration?.isActive && <span className="badge badge-success">Active</span>}
            </div>
            <p className="text-base-content/60 text-sm">
              Use your own Resend API key or register your domain through PlayaOS
            </p>

            {/* Render appropriate form/state based on integration status */}
            {/* Implementation will show form, DNS records, or active state */}
          </div>
        </div>

        {/* SMTP Card */}
        <div className={`card bg-base-100 shadow-sm ${isFree ? "opacity-50" : ""}`}>
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Server className="h-5 w-5" />
              <h3 className="card-title text-lg">SMTP</h3>
              {smtpIntegration?.isActive && <span className="badge badge-success">Active</span>}
            </div>
            <p className="text-base-content/60 text-sm">
              Connect any SMTP server (Gmail, Postmark, SendGrid, etc.)
            </p>

            {/* Render form or active state */}
          </div>
        </div>
      </div>

      {/* DNS Records Table (shown when Resend domain is pending) */}
      {resendMetadata?.dnsRecords && !resendIntegration?.isActive && (
        <div className="mt-8">
          <h3 className="mb-4 font-semibold text-lg">DNS Records for {resendMetadata.domainName as string}</h3>
          <p className="mb-4 text-base-content/60 text-sm">
            Add these records to your domain&apos;s DNS settings, then click &quot;Check verification&quot;.
          </p>
          <div className="overflow-x-auto">
            <table className="table table-sm w-full">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Name</th>
                  <th>Value</th>
                  <th>TTL</th>
                </tr>
              </thead>
              <tbody>
                {(resendMetadata.dnsRecords as Array<Record<string, string>>).map((record, i) => (
                  <tr key={i}>
                    <td>{record.type}</td>
                    <td className="font-mono text-xs">{record.name}</td>
                    <td className="max-w-xs truncate font-mono text-xs">{record.value}</td>
                    <td>{record.ttl}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
```

Note: The card forms need client-side interactivity (form submission, copy buttons). Extract forms into `"use client"` components in subsequent tasks if needed. For MVP, use server actions directly via `<form action={...}>`.

**Step 2: Commit**

```bash
git add src/app/\(platform\)/orgs/\[orgId\]/integrations/page.tsx
git commit -m "feat(ui): add org integrations page with provider cards"
```

---

### Task 11: Add Integrations Link to Org Settings Navigation

**Files:**
- Modify: `src/app/(platform)/orgs/[orgId]/settings/page.tsx`

**Step 1: Add a link to the integrations page**

Add a navigation card below the Custom Domain section:

```tsx
<div className="card mb-8 bg-base-100 shadow">
  <div className="card-body">
    <h2 className="card-title">Email Integrations</h2>
    <p className="mb-4 text-base-content/60 text-sm">
      Configure how your camp sends emails to members.
    </p>
    <Link href={`/orgs/${orgId}/integrations`} className="btn btn-outline">
      Manage integrations
    </Link>
  </div>
</div>
```

Add `import Link from "next/link"` at the top.

**Step 2: Commit**

```bash
git add src/app/\(platform\)/orgs/\[orgId\]/settings/page.tsx
git commit -m "feat(ui): add integrations link to org settings page"
```

---

### Task 12: Platform Settings Integrations Page

**Files:**
- Create: `src/app/(platform)/settings/integrations/page.tsx`
- Create: `src/app/(platform)/settings/integrations/actions.ts`

**Step 1: Write the platform actions (simplified — same pattern as org actions but `scope: "platform"`, `orgId: null`)**

```ts
// src/app/(platform)/settings/integrations/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq, isNull } from "drizzle-orm";

import { encryptCredentials } from "@/lib/crypto/integration";
import { db } from "@/lib/drizzle";
import { orgIntegrations } from "@/lib/drizzle/schema/schema";

async function requirePlatformAdmin() {
  const { userId } = await auth();
  if (!userId) redirect("/login");
  // TODO: Check platform-level admin role when RBAC is added
  return { userId };
}

export async function savePlatformResend(formData: FormData) {
  await requirePlatformAdmin();
  const apiKey = formData.get("apiKey") as string;
  if (!apiKey?.startsWith("re_")) return { error: "Invalid Resend API key" };

  const encrypted = encryptCredentials({ apiKey });

  await db
    .insert(orgIntegrations)
    .values({
      orgId: null,
      scope: "platform",
      provider: "resend",
      credentials: encrypted,
      isActive: true,
      verifiedAt: new Date(),
    })
    .onConflictDoUpdate({
      // The unique index uses COALESCE, so we handle this manually
      target: [orgIntegrations.provider],
      set: { credentials: encrypted, isActive: true, verifiedAt: new Date(), updatedAt: new Date() },
    });

  revalidatePath("/settings/integrations");
  return { success: true };
}
```

Note: The `onConflictDoUpdate` for platform rows may need adjustment due to the `COALESCE` index. The implementer should test this with an actual DB insert and handle the unique constraint accordingly — potentially using a raw query or a select-then-insert/update pattern.

**Step 2: Write the page**

Same card layout as org integrations page, but simpler — only one card for the active platform provider. Shows which provider is currently sending platform emails.

**Step 3: Add link in platform settings page**

In `src/app/(platform)/settings/page.tsx`, add a link to `/settings/integrations`.

**Step 4: Commit**

```bash
git add src/app/\(platform\)/settings/integrations/
git commit -m "feat(ui): add platform settings integrations page"
```

---

### Task 13: Smoke Test — Build & Lint

**Step 1: Run the build**

Run: `pnpm run build`
Expected: Build succeeds with no type errors

**Step 2: Run linter**

Run: `npx biome check`
Expected: No errors

**Step 3: Run all tests**

Run: `pnpm test`
Expected: All tests pass

**Step 4: Fix any issues found**

Address build errors, type mismatches, or lint violations.

**Step 5: Final commit**

```bash
git add -A
git commit -m "chore: fix build/lint issues from email integrations"
```

---

## Dependency Graph

```
Task 1 (DB migration)
  └─→ Task 5 (resolve — needs orgIntegrations schema)
      └─→ Task 7 (refactor client — needs getEmailProvider)
          └─→ Task 8 (update call sites)

Task 2 (crypto)
  └─→ Task 5 (resolve — needs decryptCredentials)
  └─→ Task 9 (actions — needs encryptCredentials)

Task 3 (ResendProvider)
  └─→ Task 5 (resolve — needs ResendProvider)

Task 4 (SmtpProvider)
  └─→ Task 5 (resolve — needs SmtpProvider)

Task 6 (plan limit noun) — independent

Task 9 (server actions)
  └─→ Task 10 (org UI — needs actions)

Task 10 (org UI)
  └─→ Task 11 (nav link)

Task 12 (platform UI) — depends on Task 2 (crypto) only

Task 13 (smoke test) — runs last
```

**Parallelizable:**
- Tasks 1, 2, 3, 4, 6 can all run in parallel
- Tasks 9, 12 can run in parallel once their deps are done
- Tasks 10, 11 are sequential
