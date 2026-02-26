# Bulk Import Members — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a 3-step modal to `/admin/members` that lets admins upload a CSV of existing campers, create auth users + profiles in Supabase, and send a welcome broadcast via Resend Broadcasts API.

**Architecture:** Client-side CSV parsing and validation in a DaisyUI stepper modal. Server actions handle duplicate checking (against existing profiles), sequential `auth.admin.createUser()` calls with profile updates, and Resend Audience/Broadcast API integration. The `handle_new_user` trigger auto-creates profiles; we update them with extra fields after creation.

**Tech Stack:** Next.js 16 server actions, Supabase admin auth API, Resend SDK (audiences, contacts, broadcasts), React Email, DaisyUI modal/steps, `@react-email/render` for HTML conversion.

**Design Spec:** See `docs/plans/2026-02-05-bulk-import-members-design.md` in this same branch for full requirements.

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `src/lib/contracts/emails.ts` | Modify | Add `bulk_import_welcome` email type |
| `src/lib/email/templates/bulk-import-welcome.tsx` | Create | Welcome email template for imported campers |
| `src/lib/email/resend-broadcasts.ts` | Create | Resend Audiences + Contacts + Broadcasts API wrapper |
| `src/lib/email/resend-broadcasts.test.ts` | Create | Tests for Resend API wrapper |
| `src/lib/csv/parse.ts` | Create | CSV parsing + column mapping + row validation |
| `src/lib/csv/parse.test.ts` | Create | Tests for CSV parser |
| `src/app/(portal)/admin/members/import-actions.ts` | Create | Server actions: validateEmails, bulkCreateUsers, sendWelcomeBroadcast |
| `src/app/(portal)/admin/members/import-actions.test.ts` | Create | Tests for import server actions |
| `src/app/(portal)/admin/members/import-modal.tsx` | Create | 3-step modal: Upload → Preview → Import |
| `src/app/(portal)/admin/members/page.tsx` | Modify | Add "Import Members" button, render modal |

---

## Task 1: Add `bulk_import_welcome` Email Type

**Files:**
- Modify: `src/lib/contracts/emails.ts`

**Step 1: Add the email type to the contract**

In `src/lib/contracts/emails.ts`, add `"bulk_import_welcome"` to the `EMAIL_TYPES` array (after `"new_applicant_notification"`):

```typescript
export const EMAIL_TYPES = [
  // ... existing types ...
  "new_applicant_notification",
  "bulk_import_welcome",
] as const;
```

Also add it to a new category group at the bottom:

```typescript
/** Bulk operations emails */
export const BULK_EMAIL_TYPES: EmailType[] = ["bulk_import_welcome"];
```

**Step 2: Verify no type errors**

Run: `pnpm tsc --noEmit --pretty 2>&1 | head -20`
Expected: No new errors (pre-existing ones are OK)

**Step 3: Commit**

```bash
git add src/lib/contracts/emails.ts
git commit -m "feat(email): add bulk_import_welcome email type"
```

---

## Task 2: Create Welcome Email Template

**Files:**
- Create: `src/lib/email/templates/bulk-import-welcome.tsx`

**Step 1: Write the email template**

Follow the pattern from `src/lib/email/templates/broadcast.tsx` and `base-template.tsx`:

```tsx
import { Button, Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface BulkImportWelcomeEmailProps {
  firstName: string;
}

export function BulkImportWelcomeEmail({ firstName }: BulkImportWelcomeEmailProps) {
  return (
    <BaseTemplate preview="Welcome to the New Waffles & House Portal">
      <Text style={styles.heading}>Welcome to the New Waffles & House Portal</Text>

      <Text style={styles.paragraph}>Hey {firstName},</Text>

      <Text style={styles.paragraph}>
        We built a shiny new home base for our camp — your profile, shifts,
        payments, and everything camp-related lives here now.
      </Text>

      <Section style={{ textAlign: "center" as const }}>
        <Button href="https://app.wafflecamp.com" style={styles.button}>
          Visit app.wafflecamp.com
        </Button>
      </Section>

      <Text style={styles.paragraph}>
        Once you're in, here's what to do:
      </Text>

      <Text style={styles.paragraph}>
        1. Complete your profile{"\n"}
        2. Pay your camp dues{"\n"}
        3. Join the WhatsApp group{"\n"}
        4. Read the Meownual
      </Text>

      <Text style={styles.paragraph}>See you on the playa!</Text>
    </BaseTemplate>
  );
}
```

**Step 2: Verify it compiles**

Run: `pnpm tsc --noEmit --pretty 2>&1 | head -20`
Expected: No new errors

**Step 3: Commit**

```bash
git add src/lib/email/templates/bulk-import-welcome.tsx
git commit -m "feat(email): add bulk import welcome email template"
```

---

## Task 3: Create CSV Parser Utility

**Files:**
- Create: `src/lib/csv/parse.ts`
- Create: `src/lib/csv/parse.test.ts`

**Step 1: Write the failing tests**

```typescript
// src/lib/csv/parse.test.ts
import { describe, it, expect } from "vitest";
import { parseCSV, mapColumns, validateRows, type ImportRow, type ValidationResult } from "./parse";

describe("parseCSV", () => {
  it("parses basic CSV with headers", () => {
    const csv = "name,email\nAlice,alice@example.com\nBob,bob@example.com";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
  });

  it("handles quoted fields with commas", () => {
    const csv = 'name,email\n"Last, First",test@example.com';
    const result = parseCSV(csv);
    expect(result.rows[0][0]).toBe("Last, First");
  });

  it("trims whitespace from values", () => {
    const csv = "name , email \n  Alice  , alice@example.com  ";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
  });

  it("skips empty rows", () => {
    const csv = "name,email\nAlice,alice@example.com\n\nBob,bob@example.com\n";
    const result = parseCSV(csv);
    expect(result.rows).toHaveLength(2);
  });
});

describe("mapColumns", () => {
  it("maps exact header names case-insensitively", () => {
    const headers = ["Name", "Email", "Phone"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1, phone: 2 });
  });

  it("maps common aliases", () => {
    const headers = ["Full Name", "Email Address", "Phone Number", "Playa Name"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1, phone: 2, playa_name: 3 });
  });

  it("maps year_joined and role/status", () => {
    const headers = ["name", "email", "Year Joined", "Role", "Status"];
    const mapping = mapColumns(headers);
    expect(mapping.year_joined).toBe(2);
    expect(mapping.role).toBe(3);
    expect(mapping.status).toBe(4);
  });

  it("ignores unknown columns", () => {
    const headers = ["name", "email", "favorite_color"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1 });
  });
});

describe("validateRows", () => {
  const mapping = { name: 0, email: 1, phone: 2 };

  it("returns valid rows when all required fields present", () => {
    const rows = [["Alice", "alice@example.com", "555-1234"]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Alice");
    expect(result[0].data.email).toBe("alice@example.com");
  });

  it("flags missing name", () => {
    const rows = [["", "alice@example.com", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("name");
  });

  it("flags missing email", () => {
    const rows = [["Alice", "", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("email");
  });

  it("flags invalid email format", () => {
    const rows = [["Alice", "not-an-email", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("email");
  });

  it("flags duplicate emails within the batch", () => {
    const rows = [
      ["Alice", "alice@example.com", ""],
      ["Alice 2", "alice@example.com", ""],
    ];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[1].valid).toBe(false);
    expect(result[1].error).toContain("duplicate");
  });

  it("applies default role and status when not mapped", () => {
    const rows = [["Alice", "alice@example.com", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].data.role).toBe("member");
    expect(result[0].data.status).toBe("active");
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm vitest run src/lib/csv/parse.test.ts`
Expected: FAIL — module `./parse` not found

**Step 3: Implement the CSV parser**

```typescript
// src/lib/csv/parse.ts

/** A parsed import row ready for server-side validation and creation */
export interface ImportRow {
  name: string;
  email: string;
  phone?: string;
  playa_name?: string;
  year_joined?: string;
  role: string;
  status: string;
}

export interface ValidationResult {
  rowIndex: number;
  valid: boolean;
  error?: string;
  data: ImportRow;
}

/** Known CSV field names and their common aliases */
type KnownField = "name" | "email" | "phone" | "playa_name" | "year_joined" | "role" | "status";

type ColumnMapping = Partial<Record<KnownField, number>>;

const COLUMN_ALIASES: Record<string, KnownField> = {
  name: "name",
  "full name": "name",
  full_name: "name",
  email: "email",
  "email address": "email",
  email_address: "email",
  phone: "phone",
  "phone number": "phone",
  phone_number: "phone",
  "playa name": "playa_name",
  playa_name: "playa_name",
  playa: "playa_name",
  "year joined": "year_joined",
  year_joined: "year_joined",
  year: "year_joined",
  role: "role",
  status: "status",
};

/**
 * Parse a CSV string into headers and rows.
 * Handles quoted fields (with commas inside quotes).
 */
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const fields: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        fields.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    fields.push(current.trim());
    return fields;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);

  return { headers, rows };
}

/**
 * Map CSV headers to known field indices using case-insensitive alias matching.
 * Unknown headers are silently ignored.
 */
export function mapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};

  for (let i = 0; i < headers.length; i++) {
    const normalized = headers[i].toLowerCase().trim();
    const field = COLUMN_ALIASES[normalized];
    if (field && mapping[field] === undefined) {
      mapping[field] = i;
    }
  }

  return mapping;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate parsed rows against the column mapping.
 * Checks: required fields (name, email), email format, in-batch duplicates.
 * Applies defaults: role="member", status="active".
 */
export function validateRows(rows: string[][], mapping: ColumnMapping): ValidationResult[] {
  const seenEmails = new Set<string>();

  return rows.map((row, rowIndex) => {
    const get = (field: KnownField): string => {
      const idx = mapping[field];
      return idx !== undefined ? (row[idx] ?? "").trim() : "";
    };

    const name = get("name");
    const email = get("email").toLowerCase();
    const phone = get("phone") || undefined;
    const playa_name = get("playa_name") || undefined;
    const year_joined = get("year_joined") || undefined;
    const role = get("role") || "member";
    const status = get("status") || "active";

    const data: ImportRow = { name, email, phone, playa_name, year_joined, role, status };

    if (!name) {
      return { rowIndex, valid: false, error: "Missing required field: name", data };
    }
    if (!email) {
      return { rowIndex, valid: false, error: "Missing required field: email", data };
    }
    if (!EMAIL_REGEX.test(email)) {
      return { rowIndex, valid: false, error: "Invalid email format", data };
    }
    if (seenEmails.has(email)) {
      return { rowIndex, valid: false, error: `Duplicate email in file: ${email}`, data };
    }

    seenEmails.add(email);
    return { rowIndex, valid: true, data };
  });
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/lib/csv/parse.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/lib/csv/parse.ts src/lib/csv/parse.test.ts
git commit -m "feat(csv): add CSV parser with column mapping and row validation"
```

---

## Task 4: Create Resend Broadcasts API Wrapper

**Files:**
- Create: `src/lib/email/resend-broadcasts.ts`
- Create: `src/lib/email/resend-broadcasts.test.ts`

**Step 1: Write the failing tests**

```typescript
// src/lib/email/resend-broadcasts.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAudienceCreate = vi.fn();
const mockContactCreate = vi.fn();
const mockBroadcastCreate = vi.fn();
const mockBroadcastSend = vi.fn();

vi.mock("resend", () => ({
  Resend: vi.fn(() => ({
    audiences: { create: mockAudienceCreate },
    contacts: { create: mockContactCreate },
    broadcasts: { create: mockBroadcastCreate, send: mockBroadcastSend },
  })),
}));

import { createAudienceWithContacts, createAndSendBroadcast } from "./resend-broadcasts";

describe("createAudienceWithContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAudienceCreate.mockResolvedValue({ data: { id: "aud_123" }, error: null });
    mockContactCreate.mockResolvedValue({ data: { id: "contact_1" }, error: null });
  });

  it("creates an audience and adds contacts", async () => {
    const contacts = [
      { email: "alice@example.com", firstName: "Alice" },
      { email: "bob@example.com", firstName: "Bob" },
    ];

    const result = await createAudienceWithContacts("Test Batch", contacts);

    expect(result.audienceId).toBe("aud_123");
    expect(mockAudienceCreate).toHaveBeenCalledWith({ name: "Test Batch" });
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
    expect(mockContactCreate).toHaveBeenCalledWith({
      audienceId: "aud_123",
      email: "alice@example.com",
      firstName: "Alice",
    });
  });

  it("throws when audience creation fails", async () => {
    mockAudienceCreate.mockResolvedValue({ data: null, error: { message: "Rate limited" } });

    await expect(
      createAudienceWithContacts("Test", [{ email: "a@b.com", firstName: "A" }]),
    ).rejects.toThrow("Failed to create audience");
  });

  it("continues when individual contact fails", async () => {
    mockContactCreate
      .mockResolvedValueOnce({ data: null, error: { message: "Bad email" } })
      .mockResolvedValueOnce({ data: { id: "c2" }, error: null });

    const result = await createAudienceWithContacts("Test", [
      { email: "bad@", firstName: "Bad" },
      { email: "good@example.com", firstName: "Good" },
    ]);

    // Should not throw — partial contact adds are OK
    expect(result.audienceId).toBe("aud_123");
    expect(mockContactCreate).toHaveBeenCalledTimes(2);
  });
});

describe("createAndSendBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBroadcastCreate.mockResolvedValue({ data: { id: "bc_123" }, error: null });
    mockBroadcastSend.mockResolvedValue({ data: { id: "bc_123" }, error: null });
  });

  it("creates and sends a broadcast", async () => {
    const result = await createAndSendBroadcast({
      audienceId: "aud_123",
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
    });

    expect(result.broadcastId).toBe("bc_123");
    expect(mockBroadcastCreate).toHaveBeenCalledWith({
      audienceId: "aud_123",
      from: expect.stringContaining("@"),
      subject: "Welcome!",
      html: "<h1>Hi</h1>",
    });
    expect(mockBroadcastSend).toHaveBeenCalledWith("bc_123");
  });

  it("throws when broadcast creation fails", async () => {
    mockBroadcastCreate.mockResolvedValue({ data: null, error: { message: "Invalid audience" } });

    await expect(
      createAndSendBroadcast({ audienceId: "bad", subject: "Hi", html: "<p>hi</p>" }),
    ).rejects.toThrow("Failed to create broadcast");
  });

  it("throws when broadcast send fails", async () => {
    mockBroadcastSend.mockResolvedValue({ data: null, error: { message: "Send failed" } });

    await expect(
      createAndSendBroadcast({ audienceId: "aud_123", subject: "Hi", html: "<p>hi</p>" }),
    ).rejects.toThrow("Failed to send broadcast");
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm vitest run src/lib/email/resend-broadcasts.test.ts`
Expected: FAIL — module not found

**Step 3: Implement the Resend broadcasts wrapper**

```typescript
// src/lib/email/resend-broadcasts.ts
import { Resend } from "resend";

import { DEFAULT_EMAIL_FROM, DEFAULT_EMAIL_FROM_NAME } from "@/lib/contracts/emails";

let resendInstance: Resend | null = null;

function getResend(): Resend {
  if (!resendInstance) {
    resendInstance = new Resend(process.env.RESEND_API_KEY);
  }
  return resendInstance;
}

const FROM_EMAIL = process.env.EMAIL_FROM || DEFAULT_EMAIL_FROM;
const FROM_NAME = process.env.EMAIL_FROM_NAME || DEFAULT_EMAIL_FROM_NAME;

interface Contact {
  email: string;
  firstName: string;
}

/**
 * Create a Resend audience and add contacts to it.
 * Used for bulk import to group imported members before broadcasting.
 */
export async function createAudienceWithContacts(
  audienceName: string,
  contacts: Contact[],
): Promise<{ audienceId: string }> {
  const resend = getResend();

  const { data: audience, error: audienceError } = await resend.audiences.create({
    name: audienceName,
  });

  if (audienceError || !audience) {
    throw new Error(`Failed to create audience: ${audienceError?.message ?? "unknown error"}`);
  }

  // Add contacts sequentially to avoid rate limits
  for (const contact of contacts) {
    const { error } = await resend.contacts.create({
      audienceId: audience.id,
      email: contact.email,
      firstName: contact.firstName,
    });

    if (error) {
      console.error(`[Resend] Failed to add contact ${contact.email}:`, error.message);
      // Continue — partial contact adds are OK
    }
  }

  return { audienceId: audience.id };
}

/**
 * Create a Resend broadcast and immediately send it.
 * The broadcast is sent to the audience specified by audienceId.
 */
export async function createAndSendBroadcast({
  audienceId,
  subject,
  html,
}: {
  audienceId: string;
  subject: string;
  html: string;
}): Promise<{ broadcastId: string }> {
  const resend = getResend();

  const { data: broadcast, error: createError } = await resend.broadcasts.create({
    audienceId,
    from: `${FROM_NAME} <${FROM_EMAIL}>`,
    subject,
    html,
  });

  if (createError || !broadcast) {
    throw new Error(`Failed to create broadcast: ${createError?.message ?? "unknown error"}`);
  }

  const { error: sendError } = await resend.broadcasts.send(broadcast.id);

  if (sendError) {
    throw new Error(`Failed to send broadcast: ${sendError.message}`);
  }

  return { broadcastId: broadcast.id };
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/lib/email/resend-broadcasts.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/lib/email/resend-broadcasts.ts src/lib/email/resend-broadcasts.test.ts
git commit -m "feat(email): add Resend broadcasts API wrapper for bulk operations"
```

---

## Task 5: Server Actions — Validate Emails Against DB

**Files:**
- Create: `src/app/(portal)/admin/members/import-actions.ts`
- Create: `src/app/(portal)/admin/members/import-actions.test.ts`

**Step 1: Write the failing test for validateImportEmails**

```typescript
// src/app/(portal)/admin/members/import-actions.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminProfiles: vi.fn() },
}));

vi.mock("@/lib/email/resend-broadcasts", () => ({
  createAudienceWithContacts: vi.fn(),
  createAndSendBroadcast: vi.fn(),
}));

vi.mock("@react-email/render", () => ({
  render: vi.fn(() => "<html>rendered</html>"),
}));

import { createClient, createServiceClient } from "@/lib/supabase/server";
import { validateImportEmails } from "./import-actions";

describe("validateImportEmails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty duplicates when no emails exist in DB", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockIn = vi.fn().mockResolvedValue({ data: [], error: null });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn(() => ({ select: mockSelect }));
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result.duplicates).toEqual([]);
    expect(mockIn).toHaveBeenCalledWith("email", ["alice@example.com", "bob@example.com"]);
  });

  it("returns duplicates when emails already exist", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }) } };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockIn = vi.fn().mockResolvedValue({
      data: [{ email: "alice@example.com" }],
      error: null,
    });
    const mockSelect = vi.fn(() => ({ in: mockIn }));
    const mockFrom = vi.fn(() => ({ select: mockSelect }));
    vi.mocked(createServiceClient).mockReturnValue({ from: mockFrom } as any);

    const result = await validateImportEmails(["alice@example.com", "bob@example.com"]);

    expect(result.duplicates).toEqual(["alice@example.com"]);
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await validateImportEmails(["alice@example.com"]);

    expect(result).toEqual({ error: "Not authenticated" });
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: FAIL — module not found

**Step 3: Implement validateImportEmails**

```typescript
// src/app/(portal)/admin/members/import-actions.ts
"use server";

import { render } from "@react-email/render";

import { invalidate } from "@/lib/cache";
import { createAudienceWithContacts, createAndSendBroadcast } from "@/lib/email/resend-broadcasts";
import { BulkImportWelcomeEmail } from "@/lib/email/templates/bulk-import-welcome";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import type { ImportRow } from "@/lib/csv/parse";

export async function validateImportEmails(
  emails: string[],
): Promise<{ duplicates: string[] } | { error: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const supabase = createServiceClient();

  const { data, error } = await supabase.from("profiles").select("email").in("email", emails);

  if (error) return { error: error.message };

  const duplicates = (data ?? []).map((row) => row.email as string);

  return { duplicates };
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/members/import-actions.ts src/app/(portal)/admin/members/import-actions.test.ts
git commit -m "feat(import): add validateImportEmails server action"
```

---

## Task 6: Server Actions — Bulk Create Users

**Files:**
- Modify: `src/app/(portal)/admin/members/import-actions.ts`
- Modify: `src/app/(portal)/admin/members/import-actions.test.ts`

**Step 1: Write the failing test for bulkCreateUsers**

Add to `import-actions.test.ts`:

```typescript
import { bulkCreateUsers } from "./import-actions";
import type { ImportRow } from "@/lib/csv/parse";

describe("bulkCreateUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates auth users and updates profiles", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi.fn().mockResolvedValue({
      data: { user: { id: "new-user-1" } },
      error: null,
    });
    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn(() => ({ update: mockUpdate }));

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
    } as any);

    const rows: ImportRow[] = [
      { name: "Alice", email: "alice@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    expect(result).toEqual({ created: 1, failed: 0, errors: [] });
    expect(mockCreateUser).toHaveBeenCalledWith({
      email: "alice@example.com",
      email_confirm: true,
      user_metadata: { name: "Alice" },
    });
    expect(mockUpdate).toHaveBeenCalledWith({
      name: "Alice",
      phone: null,
      playa_name: null,
      role: "member",
      status: "active",
    });
  });

  it("tracks failures and continues", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const mockCreateUser = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { message: "already registered" } })
      .mockResolvedValueOnce({ data: { user: { id: "user-2" } }, error: null });

    const mockEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn(() => ({ update: mockUpdate }));

    vi.mocked(createServiceClient).mockReturnValue({
      auth: { admin: { createUser: mockCreateUser } },
      from: mockFrom,
    } as any);

    const rows: ImportRow[] = [
      { name: "Alice", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await bulkCreateUsers(rows);

    expect(result.created).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("alice@example.com");
  });
});
```

**Step 2: Run tests to verify the new tests fail**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: FAIL — `bulkCreateUsers` not exported

**Step 3: Implement bulkCreateUsers**

Add to `import-actions.ts`:

```typescript
export async function bulkCreateUsers(
  rows: ImportRow[],
): Promise<{ created: number; failed: number; errors: string[] } | { error: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const supabase = createServiceClient();

  let created = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email: row.email,
      email_confirm: true,
      user_metadata: { name: row.name },
    });

    if (createError || !newUser?.user) {
      failed++;
      errors.push(`${row.email}: ${createError?.message ?? "unknown error"}`);
      continue;
    }

    // Update the auto-created profile with extra fields
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        name: row.name,
        phone: row.phone ?? null,
        playa_name: row.playa_name ?? null,
        role: row.role,
        status: row.status,
      })
      .eq("id", newUser.user.id);

    if (updateError) {
      console.error(`[Import] Profile update failed for ${row.email}:`, updateError.message);
      // User was created, profile just wasn't fully populated — not a full failure
    }

    created++;
  }

  invalidate.adminProfiles();

  return { created, failed, errors };
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/members/import-actions.ts src/app/(portal)/admin/members/import-actions.test.ts
git commit -m "feat(import): add bulkCreateUsers server action"
```

---

## Task 7: Server Actions — Send Welcome Broadcast

**Files:**
- Modify: `src/app/(portal)/admin/members/import-actions.ts`
- Modify: `src/app/(portal)/admin/members/import-actions.test.ts`

**Step 1: Write the failing test for sendWelcomeBroadcast**

Add to `import-actions.test.ts`:

```typescript
import { createAudienceWithContacts, createAndSendBroadcast } from "@/lib/email/resend-broadcasts";
import { sendWelcomeBroadcast } from "./import-actions";

describe("sendWelcomeBroadcast", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates audience, adds contacts, and sends broadcast", async () => {
    const mockAuth = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } } }),
      },
    };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    vi.mocked(createAudienceWithContacts).mockResolvedValue({ audienceId: "aud_123" });
    vi.mocked(createAndSendBroadcast).mockResolvedValue({ broadcastId: "bc_123" });

    const rows: ImportRow[] = [
      { name: "Alice Smith", email: "alice@example.com", role: "member", status: "active" },
      { name: "Bob Jones", email: "bob@example.com", role: "member", status: "active" },
    ];

    const result = await sendWelcomeBroadcast(rows);

    expect(result).toEqual({ success: true, broadcastId: "bc_123" });
    expect(createAudienceWithContacts).toHaveBeenCalledWith(
      expect.stringContaining("Bulk Import"),
      [
        { email: "alice@example.com", firstName: "Alice" },
        { email: "bob@example.com", firstName: "Bob" },
      ],
    );
    expect(createAndSendBroadcast).toHaveBeenCalledWith({
      audienceId: "aud_123",
      subject: "Welcome to the New Waffles & House Portal",
      html: expect.any(String),
    });
  });

  it("returns error when not authenticated", async () => {
    const mockAuth = { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } };
    vi.mocked(createClient).mockResolvedValue(mockAuth as any);

    const result = await sendWelcomeBroadcast([]);
    expect(result).toEqual({ error: "Not authenticated" });
  });
});
```

**Step 2: Run tests to verify the new test fails**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: FAIL — `sendWelcomeBroadcast` not exported

**Step 3: Implement sendWelcomeBroadcast**

Add to `import-actions.ts`:

```typescript
export async function sendWelcomeBroadcast(
  rows: ImportRow[],
): Promise<{ success: true; broadcastId: string } | { error: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const today = new Date().toISOString().slice(0, 10);
  const audienceName = `Bulk Import ${today}`;

  const contacts = rows.map((row) => ({
    email: row.email,
    firstName: row.name.split(" ")[0],
  }));

  const { audienceId } = await createAudienceWithContacts(audienceName, contacts);

  // Render the React Email template to static HTML for broadcast
  const html = await render(BulkImportWelcomeEmail({ firstName: "{{first_name}}" }));

  const { broadcastId } = await createAndSendBroadcast({
    audienceId,
    subject: "Welcome to the New Waffles & House Portal",
    html,
  });

  return { success: true, broadcastId };
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/app/(portal)/admin/members/import-actions.test.ts`
Expected: All tests PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/members/import-actions.ts src/app/(portal)/admin/members/import-actions.test.ts
git commit -m "feat(import): add sendWelcomeBroadcast server action"
```

---

## Task 8: Import Modal — Full 3-Step Component

**Files:**
- Create: `src/app/(portal)/admin/members/import-modal.tsx`

**Step 1: Create the modal component**

This is a `"use client"` component with three steps: Upload → Preview → Import.

```tsx
// src/app/(portal)/admin/members/import-modal.tsx
"use client";

import { Upload, X, AlertCircle, CheckCircle } from "lucide-react";
import { useRef, useState } from "react";

import { parseCSV, mapColumns, validateRows, type ValidationResult } from "@/lib/csv/parse";
import { validateImportEmails, bulkCreateUsers, sendWelcomeBroadcast } from "./import-actions";

type Step = "upload" | "preview" | "importing";

interface ImportState {
  step: Step;
  fileName: string;
  headers: string[];
  mapping: ReturnType<typeof mapColumns>;
  validationResults: ValidationResult[];
  importResult: { created: number; failed: number; errors: string[]; broadcastId?: string } | null;
  isValidating: boolean;
  isImporting: boolean;
  error: string | null;
}

const initialState: ImportState = {
  step: "upload",
  fileName: "",
  headers: [],
  mapping: {},
  validationResults: [],
  importResult: null,
  isValidating: false,
  isImporting: false,
  error: null,
};

export function ImportMembersModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<ImportState>(initialState);

  function open() {
    setState(initialState);
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
    setState(initialState);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setState((s) => ({ ...s, error: null, isValidating: true, fileName: file.name }));

    const text = await file.text();
    const { headers, rows } = parseCSV(text);

    if (rows.length === 0) {
      setState((s) => ({ ...s, isValidating: false, error: "CSV file is empty or has no data rows." }));
      return;
    }

    const mapping = mapColumns(headers);

    if (mapping.name === undefined || mapping.email === undefined) {
      setState((s) => ({
        ...s,
        isValidating: false,
        error: 'CSV must have "name" and "email" columns. Detected columns: ' + headers.join(", "),
      }));
      return;
    }

    // Client-side validation
    const clientResults = validateRows(rows, mapping);

    // Server-side duplicate check
    const validEmails = clientResults.filter((r) => r.valid).map((r) => r.data.email);

    let serverDuplicates: string[] = [];
    if (validEmails.length > 0) {
      const serverResult = await validateImportEmails(validEmails);
      if ("error" in serverResult) {
        setState((s) => ({ ...s, isValidating: false, error: serverResult.error }));
        return;
      }
      serverDuplicates = serverResult.duplicates;
    }

    // Mark server duplicates as invalid
    const finalResults = clientResults.map((r) => {
      if (r.valid && serverDuplicates.includes(r.data.email)) {
        return { ...r, valid: false, error: `Email already exists in system: ${r.data.email}` };
      }
      return r;
    });

    setState((s) => ({
      ...s,
      step: "preview",
      headers,
      mapping,
      validationResults: finalResults,
      isValidating: false,
    }));
  }

  function removeRow(rowIndex: number) {
    setState((s) => ({
      ...s,
      validationResults: s.validationResults.filter((r) => r.rowIndex !== rowIndex),
    }));
  }

  async function handleImport() {
    setState((s) => ({ ...s, step: "importing", isImporting: true, error: null }));

    const validRows = state.validationResults.filter((r) => r.valid).map((r) => r.data);

    // Step 1: Create users
    const createResult = await bulkCreateUsers(validRows);

    if ("error" in createResult) {
      setState((s) => ({ ...s, isImporting: false, error: createResult.error }));
      return;
    }

    // Step 2: Send welcome broadcast
    let broadcastId: string | undefined;
    if (createResult.created > 0) {
      const broadcastResult = await sendWelcomeBroadcast(validRows);
      if (!("error" in broadcastResult)) {
        broadcastId = broadcastResult.broadcastId;
      }
    }

    setState((s) => ({
      ...s,
      isImporting: false,
      importResult: { ...createResult, broadcastId },
    }));
  }

  const validCount = state.validationResults.filter((r) => r.valid).length;
  const errorCount = state.validationResults.filter((r) => !r.valid).length;

  return (
    <>
      <button type="button" onClick={open} className="btn btn-secondary">
        <Upload className="h-4 w-4" />
        Import Members
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-4xl">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg">Import Members</h3>
            <button type="button" onClick={close} className="btn btn-ghost btn-sm btn-square">
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Steps indicator */}
          <ul className="steps steps-horizontal my-6 w-full">
            <li className="step step-primary">Upload</li>
            <li className={`step ${state.step !== "upload" ? "step-primary" : ""}`}>Preview</li>
            <li className={`step ${state.step === "importing" ? "step-primary" : ""}`}>Import</li>
          </ul>

          {/* Error banner */}
          {state.error && (
            <div className="alert alert-error mb-4">
              <AlertCircle className="h-4 w-4" />
              <span>{state.error}</span>
            </div>
          )}

          {/* Step 1: Upload */}
          {state.step === "upload" && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="text-center text-base-content/60">
                Upload a CSV file with <strong>name</strong> and <strong>email</strong> columns.
                <br />
                Optional columns: phone, playa_name, year_joined, role, status.
              </p>
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                className="file-input file-input-bordered w-full max-w-sm"
              />
              {state.isValidating && (
                <span className="loading loading-spinner loading-md" />
              )}
            </div>
          )}

          {/* Step 2: Preview */}
          {state.step === "preview" && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <span className="badge badge-success gap-1">
                  <CheckCircle className="h-3 w-3" /> {validCount} valid
                </span>
                {errorCount > 0 && (
                  <span className="badge badge-error gap-1">
                    <AlertCircle className="h-3 w-3" /> {errorCount} errors
                  </span>
                )}
              </div>

              <div className="max-h-96 overflow-auto">
                <table className="table table-sm">
                  <thead>
                    <tr>
                      <th />
                      <th>Name</th>
                      <th>Email</th>
                      {state.mapping.phone !== undefined && <th>Phone</th>}
                      {state.mapping.playa_name !== undefined && <th>Playa Name</th>}
                      <th>Result</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {state.validationResults.map((row) => (
                      <tr key={row.rowIndex} className={row.valid ? "" : "bg-error/10"}>
                        <td>
                          {row.valid ? (
                            <CheckCircle className="h-4 w-4 text-success" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-error" />
                          )}
                        </td>
                        <td>{row.data.name || "—"}</td>
                        <td>{row.data.email || "—"}</td>
                        {state.mapping.phone !== undefined && <td>{row.data.phone || "—"}</td>}
                        {state.mapping.playa_name !== undefined && <td>{row.data.playa_name || "—"}</td>}
                        <td>
                          {row.valid ? (
                            <span className="text-xs text-success">Ready</span>
                          ) : (
                            <span className="text-xs text-error">{row.error}</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => removeRow(row.rowIndex)}
                            className="btn btn-ghost btn-xs"
                            title="Remove row"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="modal-action">
                <button
                  type="button"
                  onClick={() => setState((s) => ({ ...s, step: "upload" }))}
                  className="btn"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={validCount === 0 || errorCount > 0}
                  className="btn btn-primary"
                >
                  Import {validCount} Members
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Importing / Summary */}
          {state.step === "importing" && (
            <div className="flex flex-col items-center gap-4 py-8">
              {state.isImporting ? (
                <>
                  <span className="loading loading-spinner loading-lg" />
                  <p>Importing members and preparing welcome email...</p>
                </>
              ) : state.importResult ? (
                <>
                  <CheckCircle className="h-12 w-12 text-success" />
                  <h4 className="font-semibold text-lg">Import Complete</h4>
                  <p>
                    {state.importResult.created} members imported.
                    {state.importResult.failed > 0 && ` ${state.importResult.failed} failed.`}
                  </p>
                  {state.importResult.broadcastId && (
                    <p className="text-base-content/60">Welcome email broadcast sent.</p>
                  )}
                  {!state.importResult.broadcastId && state.importResult.created > 0 && (
                    <p className="text-warning">
                      Welcome email broadcast could not be sent. You can send it manually from the Email page.
                    </p>
                  )}
                  {state.importResult.errors.length > 0 && (
                    <div className="w-full rounded bg-error/10 p-4">
                      <p className="mb-2 font-medium text-error">Failed rows:</p>
                      <ul className="list-disc pl-4 text-sm">
                        {state.importResult.errors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="modal-action">
                    <button type="button" onClick={close} className="btn btn-primary">
                      Done
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
```

**Step 2: Verify it compiles**

Run: `pnpm tsc --noEmit --pretty 2>&1 | head -30`
Expected: No new errors from this file

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/members/import-modal.tsx
git commit -m "feat(import): add 3-step import members modal component"
```

---

## Task 9: Wire Modal Into Members Page

**Files:**
- Modify: `src/app/(portal)/admin/members/page.tsx`

**Step 1: Add the import modal to the page**

Add import at top of `page.tsx`:

```typescript
import { ImportMembersModal } from "./import-modal";
```

Replace the current page header (lines 34-38) with a flex row that includes the button:

```tsx
<div className="flex items-center justify-between">
  <div>
    <h1 className="font-bold text-3xl">Members</h1>
    <p className="text-base-content/60">Manage camp members and their roles</p>
  </div>
  <ImportMembersModal />
</div>
```

**Step 2: Verify it compiles and renders**

Run: `pnpm tsc --noEmit --pretty 2>&1 | head -20`
Expected: No new errors

Run: `pnpm dev` and visit `/admin/members`
Expected: "Import Members" button visible in page header

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/members/page.tsx
git commit -m "feat(import): wire import modal into admin members page"
```

---

## Task 10: Manual Integration Test

**No files changed — verification only.**

**Step 1: Start local Supabase**

Run: `supabase start`

**Step 2: Create a test CSV file**

Create `/tmp/test-import.csv`:

```csv
name,email,phone,playa_name
Test User One,test-import-1@waffles.local,555-0001,Testy
Test User Two,test-import-2@waffles.local,555-0002,Tester
```

**Step 3: Test the happy path**

1. Go to `/admin/members` (logged in as super-admin)
2. Click "Import Members"
3. Upload the test CSV
4. Verify preview shows 2 valid rows with green checkmarks
5. Click "Import 2 Members"
6. Verify success screen shows "2 members imported"
7. Close modal — verify the two new users appear in the members table

**Step 4: Test validation edge cases**

1. Upload a CSV with a duplicate email (one from step 3) → flagged as "already exists"
2. Upload a CSV with missing name column → error about required columns
3. Upload a CSV with duplicate emails within the file → second row flagged as duplicate
4. Upload a CSV with an invalid email → row flagged as invalid format
5. Remove a bad row via X button → verify valid count updates

**Step 5: Clean up test users**

Delete test users via the member actions dropdown.

---

## Task 11: E2E Test (Optional)

**Files:**
- Create: `e2e/admin/members-import.spec.ts`
- Create: `e2e/admin/fixtures/test-members.csv`

**Step 1: Create test fixture**

```csv
name,email
E2E Import Test,e2e-import-test@waffles.local
```

**Step 2: Write the E2E test**

The E2E test should verify the UI flow up through preview (the actual import needs Resend API key).

```typescript
import path from "node:path";
import { test, expect } from "@playwright/test";

test.describe("Bulk Import Members", () => {
  test("opens modal, uploads CSV, and shows preview", async ({ page }) => {
    await page.goto("/admin/members");

    // Click Import button
    await page.getByRole("button", { name: "Import Members" }).click();

    // Modal should open
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText("Upload a CSV file")).toBeVisible();

    // Upload test CSV
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(path.join(__dirname, "fixtures/test-members.csv"));

    // Should advance to preview step
    await expect(page.getByText("valid")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("E2E Import Test")).toBeVisible();
  });

  test("rejects CSV without required columns", async ({ page }) => {
    await page.goto("/admin/members");
    await page.getByRole("button", { name: "Import Members" }).click();

    // Create a bad CSV inline via page.evaluate
    const badCsv = "favorite_color,age\nblue,25";
    const buffer = Buffer.from(badCsv);

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: "bad.csv",
      mimeType: "text/csv",
      buffer,
    });

    // Should show error
    await expect(page.getByText('must have "name" and "email"')).toBeVisible({ timeout: 5000 });
  });
});
```

**Step 3: Run**

Run: `pnpm test:e2e --grep "Bulk Import"`
Expected: PASS

**Step 4: Commit**

```bash
git add e2e/admin/members-import.spec.ts e2e/admin/fixtures/test-members.csv
git commit -m "test(e2e): add bulk import members E2E test"
```

---

## Dependency Graph

```
Task 1 (email type) ──────────────┐
Task 2 (email template) ──────────┤
Task 3 (CSV parser + tests) ──────┤  ← These 4 can run in PARALLEL
Task 4 (Resend wrapper + tests) ──┤
                                   │
                                   ├── Task 5 (validate action) ──┐
                                   ├── Task 6 (create action) ────┤ ← These 3 can run in PARALLEL
                                   └── Task 7 (broadcast action) ─┤
                                                                   │
                                                            Task 8 (modal component)
                                                                   │
                                                            Task 9 (wire into page)
                                                                   │
                                                            Task 10 (integration test)
                                                                   │
                                                            Task 11 (E2E test, optional)
```

Tasks 1–4 can be executed **in parallel**. Tasks 5–7 depend on 1–4 but can run in parallel with each other. Task 8 depends on all actions. Tasks 9–11 are sequential.
