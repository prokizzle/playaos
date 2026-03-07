# Playa OS — SaaS Platform Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Transform this single-tenant camp admin app into a multi-tenant SaaS platform (Playa OS) where Burning Man camps and other event orgs register, get a subdomain, and manage their organization through a CASL-gated portal.

**Architecture:** Wildcard subdomain routing resolves each request to an org. CASL enforces two orthogonal permission layers: org capability presets (what features exist) and within-org role policies (who can do what). A platform dashboard at `app.` handles registration, billing, and org settings. Content editing is inline Tiptap with no separate CMS.

**Tech Stack:** Next.js 15, Clerk (auth + orgs), Drizzle + Neon, `@casl/ability`, Tiptap, Tailwind + DaisyUI, Vercel (wildcard domains)

**Working name:** Playa OS (brand TBD)

---

## Orthogonality Map

These layers are independent and can be built/tested in isolation:

```
Layer 0: DB schema additions          ← foundation for everything
Layer 1: Subdomain routing            ← infrastructure; all portal features depend on this
Layer 2: CASL ability system          ← permission layer; portal gating depends on this
Layer 3: Platform dashboard (app.)    ← uses routing + CASL; orthogonal to portal features
Layer 4: Portal feature gating        ← applies CASL to existing features
Layer 5: Content system (Tiptap)      ← fully independent of CASL and routing logic
Layer 6: Inline editing UX            ← depends on Layer 5 only
Layer 7: Sanity removal               ← swap, not new functionality
Layer 8: Billing (Stripe)             ← last; never blocks beta
```

---

## Key File Paths

| Path | Purpose |
|------|---------|
| `middleware.ts` (root) | Request routing — subdomain → org resolution |
| `src/lib/org-context.ts` | Server-side org context helpers |
| `src/lib/casl/abilities.ts` | CASL ability definitions and types |
| `src/lib/casl/presets.ts` | Preset definitions (Theme Camp, Art Car, etc.) |
| `src/lib/casl/build-ability.ts` | Builds ability for a request |
| `src/app/(platform)/` | New app group for `app.` dashboard |
| `src/app/(portal)/` | Existing portal — add CASL gating |
| `src/app/(marketing)/` | Renamed from `(external)` — public marketing |
| `src/lib/content/` | Tiptap content helpers |
| `src/components/content-editor/` | Tiptap editor components |
| `src/components/inline-edit/` | In-page editing overlay components |

---

## Task 0: DB Schema Additions

**Files:**
- Create: `migrations/0002_playa_os_platform.sql`
- Modify: `src/lib/drizzle/schema/schema.ts`
- Modify: `src/lib/drizzle/schema/relations.ts`

### Step 1: Write the migration SQL

```sql
-- migrations/0002_playa_os_platform.sql

-- Extend organizations table
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS preset text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS custom_domain text;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS features jsonb DEFAULT '{}';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan text DEFAULT 'free';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS owner_clerk_user_id text;

CREATE UNIQUE INDEX IF NOT EXISTS organizations_custom_domain_key ON organizations(custom_domain);

-- Within-org role abilities (CASL Layer 2)
CREATE TABLE IF NOT EXISTS org_abilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role text NOT NULL,
  action text NOT NULL,
  subject text NOT NULL,
  conditions jsonb,
  inverted boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_abilities_org_role ON org_abilities(org_id, role);

-- Structured + rich content per org
CREATE TABLE IF NOT EXISTS org_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  value_text text,
  value_rich jsonb,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, key)
);

-- Email templates per org (falls back to platform default)
CREATE TABLE IF NOT EXISTS email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  subject text NOT NULL,
  body_rich jsonb NOT NULL,
  is_active boolean DEFAULT true,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, template_key)
);
```

### Step 2: Apply migration

```bash
# Apply to local Neon dev database
pnpm db:migrate
```

Expected: Migration applies without errors.

### Step 3: Update Drizzle schema

Add to `src/lib/drizzle/schema/schema.ts`:

```ts
// In the organizations table definition, add columns:
preset: text(),
customDomain: text("custom_domain"),
features: jsonb().default({}),
plan: text().default("free"),
planExpiresAt: timestamp("plan_expires_at", { withTimezone: true, mode: "string" }),
ownerClerkUserId: text("owner_clerk_user_id"),

// New table: org_abilities
export const orgAbilities = pgTable(
  "org_abilities",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    role: text().notNull(),
    action: text().notNull(),
    subject: text().notNull(),
    conditions: jsonb(),
    inverted: boolean().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    index("idx_org_abilities_org_role").on(table.orgId, table.role),
  ],
);

// New table: org_content
export const orgContent = pgTable(
  "org_content",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    key: text().notNull(),
    valueText: text("value_text"),
    valueRich: jsonb("value_rich"),
    updatedBy: uuid("updated_by").references(() => profiles.id),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    uniqueIndex("org_content_org_id_key_key").on(table.orgId, table.key),
  ],
);

// New table: email_templates
export const emailTemplates = pgTable(
  "email_templates",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    subject: text().notNull(),
    bodyRich: jsonb("body_rich").notNull(),
    isActive: boolean("is_active").default(true),
    updatedBy: uuid("updated_by").references(() => profiles.id),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
  },
  (table) => [
    uniqueIndex("email_templates_org_template_key").on(table.orgId, table.templateKey),
  ],
);
```

### Step 4: Add relations

In `src/lib/drizzle/schema/relations.ts`:

```ts
export const organizationsRelations = relations(organizations, ({ many }) => ({
  orgAbilities: many(orgAbilities),
  orgContent: many(orgContent),
  emailTemplates: many(emailTemplates),
  // ... existing relations
}));

export const orgAbilitiesRelations = relations(orgAbilities, ({ one }) => ({
  organization: one(organizations, { fields: [orgAbilities.orgId], references: [organizations.id] }),
}));

export const orgContentRelations = relations(orgContent, ({ one }) => ({
  organization: one(organizations, { fields: [orgContent.orgId], references: [organizations.id] }),
}));

export const emailTemplatesRelations = relations(emailTemplates, ({ one }) => ({
  organization: one(organizations, { fields: [emailTemplates.orgId], references: [organizations.id] }),
}));
```

### Step 5: Verify TypeScript compiles

```bash
npx tsc --noEmit
```

Expected: 0 errors.

### Step 6: Commit

```bash
git add migrations/ src/lib/drizzle/schema/
git commit -m "feat(db): add org preset, features, custom_domain, org_abilities, org_content, email_templates"
```

---

## Task 1: Subdomain Routing Middleware

**Files:**
- Create: `middleware.ts` (project root, alongside `next.config.ts`)
- Create: `src/lib/org-context.ts`
- Create: `src/lib/org-context.test.ts`

### Step 1: Write failing tests

```ts
// src/lib/org-context.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { db } from "@/lib/drizzle";

import { resolveOrgFromHost } from "./org-context";

describe("resolveOrgFromHost", () => {
  it("resolves org by slug subdomain", async () => {
    const mockOrg = { id: "org-1", slug: "waffles", customDomain: null };
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("waffles.playaos.com");
    expect(result).toEqual(mockOrg);
  });

  it("resolves org by custom domain", async () => {
    const mockOrg = { id: "org-2", slug: "waffles", customDomain: "portal.waffles.camp" };
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("portal.waffles.camp");
    expect(result).toEqual(mockOrg);
  });

  it("returns null for reserved subdomains", async () => {
    const result = await resolveOrgFromHost("app.playaos.com");
    expect(result).toBeNull();
    expect(db.query.organizations.findFirst).not.toHaveBeenCalled();
  });

  it("returns null for www", async () => {
    const result = await resolveOrgFromHost("www.playaos.com");
    expect(result).toBeNull();
  });

  it("returns null for base domain (no subdomain)", async () => {
    const result = await resolveOrgFromHost("playaos.com");
    expect(result).toBeNull();
  });
});
```

### Step 2: Run tests to confirm they fail

```bash
pnpm test -- --run src/lib/org-context.test.ts
```

Expected: FAIL — module not found.

### Step 3: Implement `src/lib/org-context.ts`

```ts
import { or, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

const RESERVED_SUBDOMAINS = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.com";

/**
 * Extract subdomain from host, or null if it's the base domain / www.
 * Returns the raw subdomain string (not validated against DB).
 */
export function extractSubdomain(host: string): string | null {
  // Strip port
  const hostname = host.split(":")[0];

  // Check if this is a subdomain of the base domain
  if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
    const subdomain = hostname.slice(0, -(`.${BASE_DOMAIN}`.length));
    if (!subdomain || RESERVED_SUBDOMAINS.has(subdomain)) return null;
    return subdomain;
  }

  // Otherwise it might be a custom domain — return null for subdomain
  // but caller can still try to resolve by custom_domain
  return null;
}

export type ResolvedOrg = {
  id: string;
  slug: string;
  name: string;
  customDomain: string | null;
  features: Record<string, unknown>;
  preset: string | null;
  plan: string;
};

/**
 * Resolve an org from a host header.
 * Checks subdomain first, then custom_domain match.
 * Returns null for reserved subdomains, www, and base domain.
 */
export async function resolveOrgFromHost(host: string): Promise<ResolvedOrg | null> {
  const hostname = host.split(":")[0];

  // Reserved or base domain
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}` || hostname === `app.${BASE_DOMAIN}`) {
    return null;
  }

  const subdomain = extractSubdomain(hostname);

  // Custom domain (no matching subdomain pattern)
  if (!subdomain) {
    return db.query.organizations.findFirst({
      where: eq(organizations.customDomain, hostname),
      columns: { id: true, slug: true, name: true, customDomain: true, features: true, preset: true, plan: true },
    }) ?? null;
  }

  // Subdomain match
  return db.query.organizations.findFirst({
    where: eq(organizations.slug, subdomain),
    columns: { id: true, slug: true, name: true, customDomain: true, features: true, preset: true, plan: true },
  }) ?? null;
}
```

### Step 4: Run tests

```bash
pnpm test -- --run src/lib/org-context.test.ts
```

Expected: All tests PASS.

### Step 5: Write the middleware

```ts
// middleware.ts (project root)
import { NextResponse, type NextRequest } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.com";

// Public routes that never need auth
const isPublicRoute = createRouteMatcher([
  "/",
  "/apply(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/booking/(.*)",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/studio(.*)",
]);

export default clerkMiddleware(async (auth, request) => {
  const host = request.headers.get("host") ?? "";
  const hostname = host.split(":")[0];
  const url = request.nextUrl;

  // --- Platform dashboard (app.) ---
  if (hostname === `app.${BASE_DOMAIN}`) {
    if (!isPublicRoute(request)) await auth.protect();
    return NextResponse.next();
  }

  // --- Marketing site (www. or base domain) ---
  if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
    return NextResponse.next();
  }

  // --- Org portal (subdomain or custom domain) ---
  // We don't resolve the org here (avoid DB calls in middleware on every request).
  // Instead, we inject the host as a header — org resolution happens in layouts/pages
  // using resolveOrgFromHost(), which benefits from Next.js cache.
  const response = NextResponse.next();
  response.headers.set("x-org-host", host);

  if (!isPublicRoute(request)) {
    await auth.protect();
  }

  return response;
});

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
```

### Step 6: Create `src/lib/org-context.server.ts` — server component helper

```ts
// src/lib/org-context.server.ts
// Server-component helper: reads x-org-host header (set by middleware)
// and resolves org from DB (cached).
import { headers } from "next/headers";
import { cache } from "react";
import { notFound } from "next/navigation";

import { resolveOrgFromHost } from "./org-context";

/**
 * Cached per-request org resolver for server components.
 * Uses React cache() so the DB lookup runs at most once per request.
 */
export const getRequestOrg = cache(async () => {
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) return null;
  return resolveOrgFromHost(host);
});

/**
 * Like getRequestOrg but throws notFound() if org doesn't exist.
 * Use in portal layouts/pages.
 */
export async function requireRequestOrg() {
  const org = await getRequestOrg();
  if (!org) notFound();
  return org;
}
```

### Step 7: Verify build

```bash
pnpm run build
```

Expected: Builds successfully.

### Step 8: Commit

```bash
git add middleware.ts src/lib/org-context.ts src/lib/org-context.server.ts src/lib/org-context.test.ts
git commit -m "feat(routing): add subdomain middleware and org-context resolver"
```

---

## Task 2: CASL Ability System

**Files:**
- Create: `src/lib/casl/abilities.ts`
- Create: `src/lib/casl/presets.ts`
- Create: `src/lib/casl/build-ability.ts`
- Create: `src/lib/casl/build-ability.test.ts`
- Create: `src/hooks/use-ability.ts`

### Step 1: Install CASL

```bash
pnpm add @casl/ability
```

### Step 2: Define ability types

```ts
// src/lib/casl/abilities.ts
import { AbilityBuilder, PureAbility, type AbilityClass } from "@casl/ability";

// ─── Layer 1: Org features (platform-level) ───────────────────────────────
export type OrgFeature =
  | "ApplicationWorkflow"
  | "ShelterManagement"
  | "ShiftScheduling"
  | "DuesPayments"
  | "KitchenManagement"
  | "DocumentManagement"
  | "BudgetManagement"
  | "VehicleRegistration"
  | "CrewManagement"
  | "SummerCamp"
  | "ContentEditor";

// ─── Layer 2: Within-org subjects (portal-level) ──────────────────────────
export type OrgSubject =
  | "Member"
  | "Application"
  | "Shift"
  | "Shelter"
  | "Payment"
  | "Document"
  | "Budget"
  | "Vehicle"
  | "Directory"
  | "Announcement"
  | "OrgContent"
  | "EmailTemplate"
  | "OrgSettings";

export type OrgAction = "read" | "create" | "update" | "delete" | "manage" | "access" | "signup";

// Combined ability type used throughout the app
export type AppAbility = PureAbility<[OrgAction, OrgFeature | OrgSubject]>;
export const AppAbility = PureAbility as AbilityClass<AppAbility>;
```

### Step 3: Define presets

```ts
// src/lib/casl/presets.ts
import { AbilityBuilder } from "@casl/ability";
import { AppAbility } from "./abilities";

export type OrgPreset = "theme_camp" | "art_car" | "mutant_vehicle" | "festival_camp" | "other";

/**
 * Returns the default org feature abilities for a given preset.
 * Stored as JSONB in organizations.features at registration time.
 */
export function buildPresetFeatures(preset: OrgPreset) {
  const { can, cannot, build } = new AbilityBuilder(AppAbility);

  // All presets get these
  can("access", "ShiftScheduling");
  can("access", "DuesPayments");
  can("access", "DocumentManagement");
  can("access", "ContentEditor");

  switch (preset) {
    case "theme_camp":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "KitchenManagement");
      can("access", "BudgetManagement");
      can("access", "SummerCamp");
      cannot("access", "VehicleRegistration");
      cannot("access", "CrewManagement");
      break;

    case "art_car":
      can("access", "VehicleRegistration");
      can("access", "CrewManagement");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      break;

    case "mutant_vehicle":
      can("access", "VehicleRegistration");
      can("access", "CrewManagement");
      cannot("access", "ApplicationWorkflow");
      cannot("access", "ShelterManagement");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      break;

    case "festival_camp":
    case "other":
      can("access", "ApplicationWorkflow");
      can("access", "ShelterManagement");
      can("access", "BudgetManagement");
      cannot("access", "VehicleRegistration");
      cannot("access", "KitchenManagement");
      cannot("access", "SummerCamp");
      break;
  }

  return build();
}

/**
 * Default within-org role abilities seeded at org creation.
 * Can be customized per org via org_abilities table.
 */
export const DEFAULT_ROLE_ABILITIES: Record<string, Array<{ action: string; subject: string; inverted?: boolean }>> = {
  super_admin: [
    { action: "manage", subject: "all" },
  ],
  admin: [
    { action: "manage", subject: "Member" },
    { action: "manage", subject: "Application" },
    { action: "manage", subject: "Shift" },
    { action: "manage", subject: "Shelter" },
    { action: "manage", subject: "Payment" },
    { action: "manage", subject: "Document" },
    { action: "manage", subject: "Budget" },
    { action: "manage", subject: "Vehicle" },
    { action: "read", subject: "Directory" },
    { action: "manage", subject: "Announcement" },
    { action: "read", subject: "OrgContent" },
    { action: "read", subject: "EmailTemplate" },
    { action: "read", subject: "OrgSettings" },
  ],
  member: [
    { action: "read", subject: "Shift" },
    { action: "signup", subject: "Shift" },
    { action: "read", subject: "Directory" },
    { action: "read", subject: "Document" },
    { action: "read", subject: "Announcement" },
  ],
  applicant: [
    { action: "read", subject: "Announcement" },
  ],
  content_editor: [
    { action: "manage", subject: "OrgContent" },
    { action: "manage", subject: "EmailTemplate" },
    { action: "read", subject: "Member" },
  ],
};
```

### Step 4: Write failing tests for build-ability

```ts
// src/lib/casl/build-ability.test.ts
import { describe, expect, it, vi } from "vitest";
import { buildOrgAbility } from "./build-ability";

describe("buildOrgAbility", () => {
  it("super_admin can manage all", () => {
    const ability = buildOrgAbility("super_admin", [
      { action: "manage", subject: "all", inverted: false },
    ]);
    expect(ability.can("manage", "Member")).toBe(true);
    expect(ability.can("delete", "Payment")).toBe(true);
  });

  it("member can read shifts but not manage them", () => {
    const ability = buildOrgAbility("member", [
      { action: "read", subject: "Shift", inverted: false },
      { action: "signup", subject: "Shift", inverted: false },
      { action: "manage", subject: "Shift", inverted: true },
    ]);
    expect(ability.can("read", "Shift")).toBe(true);
    expect(ability.can("signup", "Shift")).toBe(true);
    expect(ability.can("manage", "Shift")).toBe(false);
  });

  it("content_editor can manage OrgContent but not Members", () => {
    const ability = buildOrgAbility("content_editor", [
      { action: "manage", subject: "OrgContent", inverted: false },
      { action: "read", subject: "Member", inverted: false },
    ]);
    expect(ability.can("manage", "OrgContent")).toBe(true);
    expect(ability.can("read", "Member")).toBe(true);
    expect(ability.can("delete", "Member")).toBe(false);
  });
});
```

### Step 5: Run to confirm failure

```bash
pnpm test -- --run src/lib/casl/build-ability.test.ts
```

Expected: FAIL — module not found.

### Step 6: Implement build-ability

```ts
// src/lib/casl/build-ability.ts
import { AbilityBuilder } from "@casl/ability";
import { AppAbility } from "./abilities";

type AbilityRule = {
  action: string;
  subject: string;
  conditions?: Record<string, unknown> | null;
  inverted?: boolean;
};

/**
 * Build a CASL ability from a flat list of rules (from org_abilities table).
 * Used server-side in requireOrgContext() and client-side via serialized rules.
 */
export function buildOrgAbility(role: string, rules: AbilityRule[]): AppAbility {
  const { can, cannot, build } = new AbilityBuilder(AppAbility);

  for (const rule of rules) {
    const fn = rule.inverted ? cannot : can;
    if (rule.conditions) {
      // @ts-expect-error - CASL accepts string subjects at runtime
      fn(rule.action as any, rule.subject as any, rule.conditions);
    } else {
      // @ts-expect-error - CASL accepts string subjects at runtime
      fn(rule.action as any, rule.subject as any);
    }
  }

  return build();
}
```

### Step 7: Run tests

```bash
pnpm test -- --run src/lib/casl/build-ability.test.ts
```

Expected: All PASS.

### Step 8: Create client-side hook

```ts
// src/hooks/use-ability.ts
"use client";

import { createContext, useContext } from "react";
import { AppAbility, type OrgAction, type OrgFeature, type OrgSubject } from "@/lib/casl/abilities";

const AbilityContext = createContext<AppAbility>(new AppAbility());

export const AbilityProvider = AbilityContext.Provider;

export function useAbility() {
  return useContext(AbilityContext);
}

export function useCan(action: OrgAction, subject: OrgFeature | OrgSubject): boolean {
  const ability = useAbility();
  return ability.can(action, subject);
}
```

### Step 9: Commit

```bash
git add src/lib/casl/ src/hooks/use-ability.ts
git commit -m "feat(casl): add ability types, presets, and build-ability"
```

---

## Task 3: Wire CASL into `requireOrgContext()`

**Files:**
- Modify: `src/lib/auth/clerk.ts`
- Modify: `src/lib/auth/clerk.ts` tests

**Goal:** `requireOrgContext()` now also returns the built CASL ability for the current user.

### Step 1: Update `requireOrgContext()`

```ts
// src/lib/auth/clerk.ts — updated return
import { buildOrgAbility } from "@/lib/casl/build-ability";
import { orgAbilities } from "@/lib/drizzle/schema/schema";

export async function requireOrgContext() {
  const { clerkUserId, clerkOrgId } = await requireClerkAuth();

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.clerkOrgId, clerkOrgId),
  });
  if (!org) throw new AuthError("Organization not found");

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
  });
  if (!profile) throw new AuthError("Profile not found");

  // Load role abilities from DB (fall back to empty = no access)
  const rules = await db.query.orgAbilities.findMany({
    where: and(eq(orgAbilities.orgId, org.id), eq(orgAbilities.role, profile.role ?? "member")),
  });

  const ability = buildOrgAbility(profile.role ?? "member", rules);

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id,
    clerkUserId,
    clerkOrgId,
    role: profile.role,
    email: profile.email,
    ability,
  };
}
```

### Step 2: Run existing tests to confirm nothing broken

```bash
pnpm test -- --run src/lib/auth/
```

Expected: All PASS (ability is additive return value, not breaking).

### Step 3: Commit

```bash
git add src/lib/auth/clerk.ts
git commit -m "feat(casl): wire ability into requireOrgContext()"
```

---

## Task 4: Portal Layout — Inject Org + Ability

**Files:**
- Modify: `src/app/(portal)/layout.tsx`
- Create: `src/app/(portal)/ability-provider.tsx`

**Goal:** Portal layout resolves org from host, builds ability, provides both to all portal pages via context.

### Step 1: Create client-side ability provider

```tsx
// src/app/(portal)/ability-provider.tsx
"use client";
import { AbilityProvider } from "@/hooks/use-ability";
import { buildOrgAbility } from "@/lib/casl/build-ability";
import type { AppAbility } from "@/lib/casl/abilities";

type AbilityRule = { action: string; subject: string; inverted?: boolean };

export function PortalAbilityProvider({
  rules,
  children,
}: {
  rules: AbilityRule[];
  children: React.ReactNode;
}) {
  const ability = buildOrgAbility("", rules); // role baked into rules already
  return <AbilityProvider value={ability}>{children}</AbilityProvider>;
}
```

### Step 2: Update portal layout to resolve org + pass ability rules

```tsx
// src/app/(portal)/layout.tsx — add at top of layout body:
import { requireRequestOrg } from "@/lib/org-context.server";
import { requireOrgContext } from "@/lib/auth/clerk";
import { PortalAbilityProvider } from "./ability-provider";

// In the layout component:
const [org, { ability, ...ctx }] = await Promise.all([
  requireRequestOrg(),
  requireOrgContext(),
]);

// Serialize rules for client (CASL abilities aren't serializable directly)
const rules = ability.rules.map(r => ({
  action: r.action as string,
  subject: r.subject as string,
  inverted: r.inverted ?? false,
}));

// Wrap children:
return (
  <PortalAbilityProvider rules={rules}>
    {children}
  </PortalAbilityProvider>
);
```

### Step 3: Verify build

```bash
pnpm run build
```

### Step 4: Commit

```bash
git add src/app/\(portal\)/
git commit -m "feat(portal): inject org context and CASL ability into portal layout"
```

---

## Task 5: Portal Feature Gating

**Files:**
- Create: `src/components/feature-gate.tsx`
- Modify: `src/app/(portal)/admin/layout.tsx` (add feature gates to nav)

**Goal:** Nav items and page access guards use CASL. `<FeatureGate feature="ShelterManagement">` renders children only if org has the feature.

### Step 1: Write failing test

```tsx
// src/components/feature-gate.test.tsx
import { render, screen } from "@testing-library/react";
import { AppAbility } from "@/lib/casl/abilities";
import { AbilityProvider } from "@/hooks/use-ability";
import { FeatureGate } from "./feature-gate";

function makeAbility(features: string[]) {
  const { can, build } = new (require("@casl/ability").AbilityBuilder)(AppAbility);
  for (const f of features) can("access", f);
  return build();
}

it("renders children when feature is accessible", () => {
  render(
    <AbilityProvider value={makeAbility(["ShelterManagement"])}>
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>
    </AbilityProvider>
  );
  expect(screen.getByText("Shelters")).toBeInTheDocument();
});

it("renders nothing when feature is not accessible", () => {
  render(
    <AbilityProvider value={makeAbility([])}>
      <FeatureGate feature="ShelterManagement">
        <div>Shelters</div>
      </FeatureGate>
    </AbilityProvider>
  );
  expect(screen.queryByText("Shelters")).not.toBeInTheDocument();
});
```

### Step 2: Run to confirm failure

```bash
pnpm test -- --run src/components/feature-gate.test.tsx
```

### Step 3: Implement FeatureGate

```tsx
// src/components/feature-gate.tsx
"use client";
import { useCan } from "@/hooks/use-ability";
import type { OrgFeature } from "@/lib/casl/abilities";

export function FeatureGate({
  feature,
  children,
  fallback = null,
}: {
  feature: OrgFeature;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const allowed = useCan("access", feature);
  return allowed ? <>{children}</> : <>{fallback}</>;
}
```

### Step 4: Run tests

```bash
pnpm test -- --run src/components/feature-gate.test.tsx
```

Expected: All PASS.

### Step 5: Gate existing portal nav items

In the portal admin nav (find nav component via `grep -r "ShelterManagement\|shelters" src/app/\(portal\)/ --include="*.tsx" -l`), wrap each feature-specific nav item:

```tsx
<FeatureGate feature="ShelterManagement">
  <NavItem href="/admin/shelters">Shelters</NavItem>
</FeatureGate>
<FeatureGate feature="KitchenManagement">
  <NavItem href="/admin/kitchen">Kitchen</NavItem>
</FeatureGate>
// etc. for each feature-gated section
```

### Step 6: Commit

```bash
git add src/components/feature-gate.tsx src/components/feature-gate.test.tsx src/app/\(portal\)/
git commit -m "feat(casl): add FeatureGate component and gate portal nav items"
```

---

## Task 6: Seed `org_abilities` on Org Creation

**Files:**
- Create: `src/lib/casl/seed-org-abilities.ts`
- Create: `src/lib/casl/seed-org-abilities.test.ts`

**Goal:** When an org is created, seed `org_abilities` from `DEFAULT_ROLE_ABILITIES`.

### Step 1: Write failing test

```ts
// src/lib/casl/seed-org-abilities.test.ts
import { describe, expect, it, vi } from "vitest";

const mockInsertValues = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/drizzle", () => ({
  db: { insert: vi.fn(() => ({ values: mockInsertValues })) },
}));
vi.mock("@/lib/drizzle/schema/schema", () => ({
  orgAbilities: Symbol("orgAbilities"),
}));

import { seedOrgAbilities } from "./seed-org-abilities";

it("seeds abilities for all default roles", async () => {
  await seedOrgAbilities("org-123");
  // Should insert rows for super_admin, admin, member, applicant, content_editor
  expect(mockInsertValues).toHaveBeenCalledTimes(5);
  const calls = mockInsertValues.mock.calls.map((c) => c[0]);
  expect(calls.some((rows: any[]) => rows[0].role === "super_admin")).toBe(true);
  expect(calls.some((rows: any[]) => rows[0].role === "content_editor")).toBe(true);
});
```

### Step 2: Implement

```ts
// src/lib/casl/seed-org-abilities.ts
import { db } from "@/lib/drizzle";
import { orgAbilities } from "@/lib/drizzle/schema/schema";
import { DEFAULT_ROLE_ABILITIES } from "./presets";

export async function seedOrgAbilities(orgId: string): Promise<void> {
  for (const [role, rules] of Object.entries(DEFAULT_ROLE_ABILITIES)) {
    await db.insert(orgAbilities).values(
      rules.map((rule) => ({
        orgId,
        role,
        action: rule.action,
        subject: rule.subject,
        inverted: rule.inverted ?? false,
      }))
    );
  }
}
```

### Step 3: Run tests

```bash
pnpm test -- --run src/lib/casl/seed-org-abilities.test.ts
```

Expected: PASS.

### Step 4: Commit

```bash
git add src/lib/casl/seed-org-abilities.ts src/lib/casl/seed-org-abilities.test.ts
git commit -m "feat(casl): add seedOrgAbilities helper"
```

---

## Task 7: Platform Dashboard (`app.`)

**Files:**
- Create: `src/app/(platform)/layout.tsx`
- Create: `src/app/(platform)/page.tsx` — redirect to `/orgs`
- Create: `src/app/(platform)/orgs/page.tsx` — multi-org dashboard
- Create: `src/app/(platform)/orgs/new/page.tsx` — registration wizard
- Create: `src/app/(platform)/orgs/new/actions.ts`
- Create: `src/app/(platform)/orgs/[orgId]/settings/page.tsx`

### Step 1: Create platform layout

```tsx
// src/app/(platform)/layout.tsx
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return (
    <div className="min-h-screen bg-base-200">
      <PlatformNav />
      <main className="container mx-auto py-8">{children}</main>
    </div>
  );
}
```

### Step 2: Create org list page

```tsx
// src/app/(platform)/orgs/page.tsx
import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import Link from "next/link";

export default async function OrgsPage() {
  const { userId } = await auth();

  const orgs = await db.query.organizations.findMany({
    where: eq(organizations.ownerClerkUserId, userId!),
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-3xl font-bold">Your Organizations</h1>
        <Link href="/orgs/new" className="btn btn-primary">Register a camp</Link>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {orgs.map((org) => (
          <OrgCard key={org.id} org={org} />
        ))}
        {orgs.length === 0 && (
          <div className="col-span-full text-center py-16 text-base-content/60">
            No organizations yet. <Link href="/orgs/new" className="link">Register your camp.</Link>
          </div>
        )}
      </div>
    </div>
  );
}
```

### Step 3: Create registration wizard action

```ts
// src/app/(platform)/orgs/new/actions.ts
"use server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/drizzle";
import { organizations, orgAbilities } from "@/lib/drizzle/schema/schema";
import { seedOrgAbilities } from "@/lib/casl/seed-org-abilities";
import { buildPresetFeatures } from "@/lib/casl/presets";
import type { OrgPreset } from "@/lib/casl/presets";

const schema = z.object({
  name: z.string().min(2).max(80),
  slug: z.string().min(2).max(30).regex(/^[a-z0-9-]+$/),
  preset: z.enum(["theme_camp", "art_car", "mutant_vehicle", "festival_camp", "other"]),
});

const RESERVED = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export async function createOrg(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("Not authenticated");

  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { success: false, error: parsed.error.flatten() };

  const { name, slug, preset } = parsed.data;

  if (RESERVED.has(slug)) return { success: false, error: { slug: "This slug is reserved" } };

  // Check slug availability
  const existing = await db.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
  });
  if (existing) return { success: false, error: { slug: "This slug is already taken" } };

  // Create Clerk organization
  const clerk = await clerkClient();
  const clerkOrg = await clerk.organizations.createOrganization({ name, createdBy: userId });

  // Build features JSONB from preset
  const featureAbility = buildPresetFeatures(preset as OrgPreset);
  const features = featureAbility.rules.reduce((acc, rule) => {
    acc[rule.subject as string] = !rule.inverted;
    return acc;
  }, {} as Record<string, boolean>);

  // Insert org
  const [org] = await db.insert(organizations).values({
    clerkOrgId: clerkOrg.id,
    name,
    slug,
    preset,
    features,
    plan: "free",
    ownerClerkUserId: userId,
  }).returning();

  // Seed CASL role abilities
  await seedOrgAbilities(org.id);

  return { success: true, slug };
}
```

### Step 4: Write test for createOrg

```ts
// src/app/(platform)/orgs/new/actions.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn().mockResolvedValue({ userId: "clerk-user-1" }),
  clerkClient: vi.fn().mockResolvedValue({
    organizations: {
      createOrganization: vi.fn().mockResolvedValue({ id: "clerk-org-1" }),
    },
  }),
}));

const mockFindFirst = vi.fn().mockResolvedValue(null); // slug not taken
const mockInsertReturning = vi.fn().mockResolvedValue([{ id: "org-1", slug: "waffles" }]);
vi.mock("@/lib/drizzle", () => ({
  db: {
    query: { organizations: { findFirst: mockFindFirst } },
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: mockInsertReturning })) })),
  },
}));

vi.mock("@/lib/casl/seed-org-abilities", () => ({
  seedOrgAbilities: vi.fn().mockResolvedValue(undefined),
}));

import { createOrg } from "./actions";

it("creates org and returns slug on success", async () => {
  const fd = new FormData();
  fd.set("name", "Waffles Camp");
  fd.set("slug", "waffles");
  fd.set("preset", "theme_camp");

  const result = await createOrg(fd);
  expect(result).toEqual({ success: true, slug: "waffles" });
});

it("rejects reserved slugs", async () => {
  const fd = new FormData();
  fd.set("name", "App Camp");
  fd.set("slug", "app");
  fd.set("preset", "theme_camp");

  const result = await createOrg(fd);
  expect(result.success).toBe(false);
});
```

### Step 5: Run tests

```bash
pnpm test -- --run "src/app/\(platform\)/orgs/new/actions.test.ts"
```

Expected: PASS.

### Step 6: Commit

```bash
git add src/app/\(platform\)/
git commit -m "feat(platform): add org dashboard, registration wizard, and createOrg action"
```

---

## Task 8: Org Registration Wizard UI

**Files:**
- Create: `src/app/(platform)/orgs/new/page.tsx`
- Create: `src/app/(platform)/orgs/new/wizard-steps.tsx`

### Step 1: Implement preset picker + wizard

```tsx
// src/app/(platform)/orgs/new/page.tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createOrg } from "./actions";

const PRESETS = [
  {
    id: "theme_camp",
    label: "Burning Man Theme Camp",
    description: "Applications, shelters, shifts, kitchen, payments",
    features: ["Applications", "Shelters", "Shifts", "Kitchen", "Documents", "Payments"],
  },
  {
    id: "art_car",
    label: "Art Car Collective",
    description: "Vehicle registration, crew management, shifts",
    features: ["Vehicle Registration", "Crew Management", "Shifts", "Payments"],
  },
  {
    id: "mutant_vehicle",
    label: "Mutant Vehicle",
    description: "Vehicle registration, crew management",
    features: ["Vehicle Registration", "Crew Management", "Shifts"],
  },
  {
    id: "festival_camp",
    label: "Festival Camp",
    description: "Applications, shelters, shifts, payments",
    features: ["Applications", "Shelters", "Shifts", "Payments", "Documents"],
  },
  {
    id: "other",
    label: "Other",
    description: "Customize your feature set",
    features: ["Shelters", "Shifts", "Payments", "Documents"],
  },
] as const;

export default function NewOrgPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [preset, setPreset] = useState<string>("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(false);

  // Auto-generate slug from name
  const handleNameChange = (v: string) => {
    setName(v);
    setSlug(v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
  };

  const handleSubmit = async () => {
    setLoading(true);
    const fd = new FormData();
    fd.set("name", name);
    fd.set("slug", slug);
    fd.set("preset", preset);
    const result = await createOrg(fd);
    setLoading(false);
    if (!result.success) {
      setError(typeof result.error === "string" ? result.error : JSON.stringify(result.error));
      return;
    }
    router.push(`https://${result.slug}.${process.env.NEXT_PUBLIC_BASE_DOMAIN}/admin`);
  };

  // Step 1: Preset picker
  if (step === 1) return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-3xl font-bold mb-2">Register your camp</h1>
      <p className="text-base-content/60 mb-8">Choose the type that best fits your organization.</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            onClick={() => setPreset(p.id)}
            className={`card bg-base-100 shadow text-left p-4 border-2 transition ${preset === p.id ? "border-primary" : "border-transparent"}`}
          >
            <h3 className="font-semibold text-lg">{p.label}</h3>
            <p className="text-sm text-base-content/60 mt-1">{p.description}</p>
            <div className="flex flex-wrap gap-1 mt-3">
              {p.features.map((f) => (
                <span key={f} className="badge badge-sm badge-neutral">{f}</span>
              ))}
            </div>
          </button>
        ))}
      </div>
      <button className="btn btn-primary" disabled={!preset} onClick={() => setStep(2)}>
        Continue →
      </button>
    </div>
  );

  // Step 2: Name + slug
  if (step === 2) return (
    <div className="max-w-lg mx-auto">
      <h1 className="text-3xl font-bold mb-8">Name your camp</h1>
      <fieldset className="fieldset mb-4">
        <label className="fieldset-legend">Camp name</label>
        <input className="input input-bordered w-full" value={name} onChange={(e) => handleNameChange(e.target.value)} placeholder="Waffles Camp" />
      </fieldset>
      <fieldset className="fieldset mb-2">
        <label className="fieldset-legend">Subdomain</label>
        <input className="input input-bordered w-full" value={slug} onChange={(e) => setSlug(e.target.value)} />
      </fieldset>
      <p className="text-sm text-base-content/60 mb-8">
        Your portal: <strong>{slug || "yourcamp"}.{process.env.NEXT_PUBLIC_BASE_DOMAIN}</strong>
      </p>
      <div className="flex gap-2">
        <button className="btn btn-ghost" onClick={() => setStep(1)}>← Back</button>
        <button className="btn btn-primary" disabled={!name || !slug} onClick={() => setStep(3)}>Continue →</button>
      </div>
    </div>
  );

  // Step 3: Confirm
  return (
    <div className="max-w-lg mx-auto">
      <h1 className="text-3xl font-bold mb-4">Looks good!</h1>
      <div className="card bg-base-100 shadow p-6 mb-8">
        <p><strong>Name:</strong> {name}</p>
        <p><strong>Portal:</strong> {slug}.{process.env.NEXT_PUBLIC_BASE_DOMAIN}</p>
        <p><strong>Type:</strong> {PRESETS.find(p => p.id === preset)?.label}</p>
      </div>
      {error && <p className="text-error mb-4">{error}</p>}
      <div className="flex gap-2">
        <button className="btn btn-ghost" onClick={() => setStep(2)}>← Back</button>
        <button className="btn btn-primary" disabled={loading} onClick={handleSubmit}>
          {loading ? <span className="loading loading-spinner" /> : "Create my camp →"}
        </button>
      </div>
    </div>
  );
}
```

### Step 2: Commit

```bash
git add src/app/\(platform\)/orgs/new/page.tsx
git commit -m "feat(platform): add org registration wizard UI"
```

---

## Task 9: CNAME / Custom Domain Setup

**Files:**
- Create: `src/app/(platform)/orgs/[orgId]/settings/page.tsx`
- Create: `src/app/(platform)/orgs/[orgId]/settings/actions.ts`
- Create: `src/lib/vercel/domains.ts`

### Step 1: Implement Vercel domain API wrapper

```ts
// src/lib/vercel/domains.ts
const VERCEL_TOKEN = process.env.VERCEL_TOKEN;
const VERCEL_TEAM_ID = process.env.VERCEL_TEAM_ID;
const VERCEL_PROJECT_ID = process.env.VERCEL_PROJECT_ID;

export async function addVercelDomain(domain: string): Promise<{ configured: boolean }> {
  const res = await fetch(
    `https://api.vercel.com/v9/projects/${VERCEL_PROJECT_ID}/domains?teamId=${VERCEL_TEAM_ID}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${VERCEL_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: domain }),
    }
  );
  const data = await res.json();
  return { configured: data.verified ?? false };
}

export async function checkVercelDomain(domain: string): Promise<{ verified: boolean }> {
  const res = await fetch(
    `https://api.vercel.com/v9/projects/${VERCEL_PROJECT_ID}/domains/${domain}?teamId=${VERCEL_TEAM_ID}`,
    { headers: { Authorization: `Bearer ${VERCEL_TOKEN}` } }
  );
  const data = await res.json();
  return { verified: data.verified ?? false };
}
```

### Step 2: Implement save-custom-domain action

```ts
// src/app/(platform)/orgs/[orgId]/settings/actions.ts
"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { addVercelDomain } from "@/lib/vercel/domains";

const schema = z.object({
  orgId: z.string().uuid(),
  customDomain: z.string().min(4),
});

export async function saveCustomDomain(formData: FormData) {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { success: false, error: "Invalid input" };

  const { orgId, customDomain } = parsed.data;

  // Save to DB first
  await db.update(organizations).set({ customDomain }).where(eq(organizations.id, orgId));

  // Register with Vercel (async cert provisioning)
  await addVercelDomain(customDomain);

  return {
    success: true,
    instructions: {
      cname: { type: "CNAME", name: "@", value: `cname.vercel-dns.com` },
    },
  };
}
```

### Step 3: Commit

```bash
git add src/app/\(platform\)/orgs/ src/lib/vercel/
git commit -m "feat(platform): add custom domain / CNAME setup"
```

---

## Task 10: Content System — Tiptap + org_content

**Files:**
- Install: `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-placeholder`
- Create: `src/components/content-editor/rich-text-editor.tsx`
- Create: `src/lib/content/get-org-content.ts`
- Create: `src/lib/content/save-org-content.ts`
- Create: `src/lib/content/save-org-content.test.ts`

### Step 1: Install Tiptap

```bash
pnpm add @tiptap/react @tiptap/starter-kit @tiptap/extension-placeholder @tiptap/extension-character-count
```

### Step 2: Write failing test for save-org-content

```ts
// src/lib/content/save-org-content.test.ts
import { describe, expect, it, vi } from "vitest";

const mockUpsert = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/drizzle", () => ({
  db: { insert: vi.fn(() => ({ values: vi.fn(() => ({ onConflictDoUpdate: mockUpsert })) })) },
}));
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1" }),
}));

import { saveOrgContent } from "./save-org-content";

it("upserts org content by key", async () => {
  await saveOrgContent("hero_title", { valueText: "Welcome to our camp" });
  expect(mockUpsert).toHaveBeenCalled();
});
```

### Step 3: Implement

```ts
// src/lib/content/save-org-content.ts
"use server";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { orgContent } from "@/lib/drizzle/schema/schema";
import { requireOrgContext } from "@/lib/auth/clerk";

export async function saveOrgContent(
  key: string,
  value: { valueText?: string; valueRich?: unknown }
) {
  const { orgId, profileId } = await requireOrgContext();

  await db
    .insert(orgContent)
    .values({ orgId, key, ...value, updatedBy: profileId })
    .onConflictDoUpdate({
      target: [orgContent.orgId, orgContent.key],
      set: { ...value, updatedBy: profileId, updatedAt: new Date().toISOString() },
    });
}

// src/lib/content/get-org-content.ts
import { eq } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/drizzle";
import { orgContent } from "@/lib/drizzle/schema/schema";

export const getOrgContent = unstable_cache(
  async (orgId: string, key: string) => {
    return db.query.orgContent.findFirst({
      where: (t) => eq(t.orgId, orgId) && eq(t.key, key),
    });
  },
  ["org-content"],
  { revalidate: 60 }
);
```

### Step 4: Implement Tiptap editor component

```tsx
// src/components/content-editor/rich-text-editor.tsx
"use client";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { useEffect, useCallback } from "react";

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Start writing…",
  className = "",
}: {
  value?: unknown;      // Tiptap JSON
  onChange?: (json: unknown) => void;
  placeholder?: string;
  className?: string;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder }),
    ],
    content: value as any ?? "",
    onUpdate: ({ editor }) => {
      onChange?.(editor.getJSON());
    },
  });

  // Sync external value changes
  useEffect(() => {
    if (editor && value && JSON.stringify(editor.getJSON()) !== JSON.stringify(value)) {
      editor.commands.setContent(value as any);
    }
  }, [editor, value]);

  return (
    <div className={`prose max-w-none ${className}`}>
      <EditorContent editor={editor} />
    </div>
  );
}
```

### Step 5: Run tests

```bash
pnpm test -- --run src/lib/content/
```

Expected: PASS.

### Step 6: Commit

```bash
git add src/components/content-editor/ src/lib/content/
git commit -m "feat(cms): add Tiptap RichTextEditor and org_content save/get helpers"
```

---

## Task 11: Inline Editing UX

**Files:**
- Create: `src/components/inline-edit/editable-text.tsx`
- Create: `src/components/inline-edit/edit-mode-toggle.tsx`
- Create: `src/components/inline-edit/editable-rich.tsx`
- Modify: `src/app/(portal)/layout.tsx` — add edit mode context

### Step 1: Edit mode context

```tsx
// src/components/inline-edit/edit-mode-context.tsx
"use client";
import { createContext, useContext, useState } from "react";

const EditModeContext = createContext({ editMode: false, setEditMode: (_: boolean) => {} });

export function EditModeProvider({ children }: { children: React.ReactNode }) {
  const [editMode, setEditMode] = useState(false);
  return <EditModeContext.Provider value={{ editMode, setEditMode }}>{children}</EditModeContext.Provider>;
}

export const useEditMode = () => useContext(EditModeContext);
```

### Step 2: Editable text field (plain text, auto-save on blur)

```tsx
// src/components/inline-edit/editable-text.tsx
"use client";
import { useState, useRef } from "react";
import { useEditMode } from "./edit-mode-context";
import { saveOrgContent } from "@/lib/content/save-org-content";

export function EditableText({
  contentKey,
  defaultValue = "",
  as: Tag = "p",
  className = "",
}: {
  contentKey: string;
  defaultValue?: string;
  as?: keyof JSX.IntrinsicElements;
  className?: string;
}) {
  const { editMode } = useEditMode();
  const [value, setValue] = useState(defaultValue);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");

  const handleBlur = async (e: React.FocusEvent<HTMLElement>) => {
    const newValue = e.currentTarget.textContent ?? "";
    if (newValue === value) return;
    setValue(newValue);
    setSaving("saving");
    await saveOrgContent(contentKey, { valueText: newValue });
    setSaving("saved");
    setTimeout(() => setSaving("idle"), 2000);
  };

  if (!editMode) return <Tag className={className}>{value}</Tag>;

  return (
    <div className="relative group">
      <Tag
        className={`${className} outline-dashed outline-1 outline-primary/30 rounded px-1 focus:outline-primary focus:outline-2`}
        contentEditable
        suppressContentEditableWarning
        onBlur={handleBlur}
      >
        {value}
      </Tag>
      {saving === "saved" && (
        <span className="absolute -top-5 right-0 text-xs text-success">Saved ✓</span>
      )}
    </div>
  );
}
```

### Step 3: Edit mode toggle (visible to content_editor role only)

```tsx
// src/components/inline-edit/edit-mode-toggle.tsx
"use client";
import { useEditMode } from "./edit-mode-context";
import { useCan } from "@/hooks/use-ability";

export function EditModeToggle() {
  const { editMode, setEditMode } = useEditMode();
  const canEdit = useCan("manage", "OrgContent");
  if (!canEdit) return null;

  return (
    <button
      className={`btn btn-sm fixed bottom-4 right-4 z-50 shadow-lg ${editMode ? "btn-primary" : "btn-ghost border"}`}
      onClick={() => setEditMode(!editMode)}
    >
      {editMode ? "✓ Done editing" : "✏ Edit page"}
    </button>
  );
}
```

### Step 4: Commit

```bash
git add src/components/inline-edit/
git commit -m "feat(cms): add inline editing components with auto-save on blur"
```

---

## Task 12: Email Template Editor

**Files:**
- Create: `src/app/(portal)/admin/content/emails/page.tsx`
- Create: `src/app/(portal)/admin/content/emails/actions.ts`
- Create: `src/components/content-editor/merge-tag-extension.ts`

### Step 1: Tiptap merge tag extension

```ts
// src/components/content-editor/merge-tag-extension.ts
import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";

// Simple inline node that renders as {{variable_name}}
export const MergeTag = Node.create({
  name: "mergeTag",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return { variable: { default: "" } };
  },

  parseHTML() {
    return [{ tag: 'span[data-merge-tag]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, {
      "data-merge-tag": node.attrs.variable,
      class: "inline-flex items-center bg-primary/10 text-primary text-xs px-1.5 py-0.5 rounded font-mono",
    }), `{{${node.attrs.variable}}}`];
  },
});
```

### Step 2: Email template save action

```ts
// src/app/(portal)/admin/content/emails/actions.ts
"use server";
import { db } from "@/lib/drizzle";
import { emailTemplates } from "@/lib/drizzle/schema/schema";
import { requireOrgContext } from "@/lib/auth/clerk";

const TEMPLATE_VARIABLES: Record<string, string[]> = {
  member_approved: ["member_name", "camp_name", "portal_url"],
  payment_received: ["member_name", "camp_name", "amount", "payment_date"],
  shift_reminder: ["member_name", "shift_name", "shift_date", "shift_time"],
  document_ready: ["member_name", "document_name", "sign_url"],
};

export async function saveEmailTemplate(templateKey: string, subject: string, bodyRich: unknown) {
  const { orgId, profileId } = await requireOrgContext();

  await db
    .insert(emailTemplates)
    .values({ orgId, templateKey, subject, bodyRich: bodyRich as any, updatedBy: profileId })
    .onConflictDoUpdate({
      target: [emailTemplates.orgId, emailTemplates.templateKey],
      set: { subject, bodyRich: bodyRich as any, updatedBy: profileId },
    });
}

export async function getTemplateVariables(templateKey: string) {
  return TEMPLATE_VARIABLES[templateKey] ?? [];
}
```

### Step 3: Commit

```bash
git add src/app/\(portal\)/admin/content/ src/components/content-editor/merge-tag-extension.ts
git commit -m "feat(cms): add email template editor with merge tag support"
```

---

## Task 13: Remove Sanity

**Files:**
- Modify: `src/app/(external)/page.tsx` — replace Sanity calls with `getOrgContent()`
- Delete: `src/lib/sanity/` (after all callers migrated)
- Delete: `sanity.config.ts`, `sanity.cli.ts`
- Remove: `next-sanity`, `@sanity/*` packages

### Step 1: Audit Sanity usage

```bash
grep -r "from.*sanity\|from.*@sanity" src/ --include="*.ts" --include="*.tsx" -l
```

Note all files. Migrate each to `getOrgContent()` or static defaults.

### Step 2: Migrate marketing page

Replace in `src/app/(external)/page.tsx`:

```ts
// Before:
const hero = await getHeroProps();
const logo = await getLogoProps();

// After:
const heroContent = await getOrgContent(orgId, "hero_title");
const heroText = heroContent?.valueText ?? "Your camp. Organized.";
```

### Step 3: Remove Sanity packages after all callers migrated

```bash
pnpm remove next-sanity @sanity/client @sanity/image-url sanity
```

### Step 4: Delete Sanity config files

```bash
rm sanity.config.ts sanity.cli.ts
rm -rf src/lib/sanity/
rm -rf src/app/\(studio\)/
```

### Step 5: Verify build

```bash
npx tsc --noEmit && pnpm run build
```

### Step 6: Commit

```bash
git add -A
git commit -m "chore: remove Sanity, replace with Tiptap/org_content system"
```

---

## Task 14: Slug Availability API

**Files:**
- Create: `src/app/api/orgs/slug-check/route.ts`

Used by the registration wizard for live slug availability feedback.

```ts
// src/app/api/orgs/slug-check/route.ts
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

const RESERVED = new Set(["app", "www", "api", "studio", "status", "docs", "help", "admin"]);

export async function GET(request: NextRequest) {
  const slug = request.nextUrl.searchParams.get("slug")?.toLowerCase();
  if (!slug) return Response.json({ available: false, reason: "missing" });
  if (RESERVED.has(slug)) return Response.json({ available: false, reason: "reserved" });
  if (!/^[a-z0-9-]{2,30}$/.test(slug)) return Response.json({ available: false, reason: "invalid" });

  const existing = await db.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true },
  });

  return Response.json({ available: !existing });
}
```

### Commit

```bash
git add src/app/api/orgs/
git commit -m "feat(api): add slug availability check endpoint"
```

---

## Environment Variables Required

Add to `.env.local` and Vercel:

```bash
# Routing
NEXT_PUBLIC_BASE_DOMAIN=playaos.com   # or localhost:3000 for dev

# Vercel domain API (for CNAME provisioning)
VERCEL_TOKEN=...
VERCEL_TEAM_ID=...
VERCEL_PROJECT_ID=...
```

---

## Verification Checklist

After all tasks:

```bash
npx tsc --noEmit           # 0 errors
npx biome check --write    # clean
pnpm test -- --run         # all tests pass
pnpm run build             # successful
```

Manual smoke tests:
- [ ] Register new org at `app.` — org appears in Neon
- [ ] Visit `{slug}.playaos.com` — portal loads for correct org
- [ ] Art car org doesn't see Shelter nav item
- [ ] Theme camp org sees Shelter nav item
- [ ] Content editor can toggle edit mode, edit hero text, see "Saved ✓"
- [ ] Non-content-editor cannot see "Edit page" button
- [ ] Email template editor renders merge tags inline
