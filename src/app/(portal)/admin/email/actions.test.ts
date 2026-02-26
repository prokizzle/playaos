import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Track calls per table
const mockSelectResults: Record<string, { data: unknown; error: unknown }> = {};
const mockInsertResults: Record<string, { data: unknown; error: unknown }> = {};

function makeChain(table: string) {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};

  // All methods return chain for chaining, except terminal methods
  chain.select = vi.fn(() => chain);
  chain.insert = vi.fn(() => {
    const result = mockInsertResults[table] ?? { data: null, error: null };
    // Return a thenable that also has .select()
    return {
      select: vi.fn(() => ({
        single: vi.fn(() => Promise.resolve(result)),
      })),
      // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
      then: (resolve: (v: unknown) => void) => resolve(result),
    };
  });
  chain.in = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.ilike = vi.fn(() => chain);
  chain.order = vi.fn(() => chain);
  chain.limit = vi.fn(() => chain);
  chain.single = vi.fn(() => {
    const result = mockSelectResults[table] ?? { data: null, error: null };
    return Promise.resolve(result);
  });
  // Terminal: when awaited, return the select result
  // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
  chain.then = (resolve: (v: unknown) => void) => {
    const result = mockSelectResults[table] ?? { data: null, error: null };
    return resolve(result);
  };

  return chain;
}

const tableChains: Record<string, ReturnType<typeof makeChain>> = {};

function getTableChain(table: string) {
  if (!tableChains[table]) {
    tableChains[table] = makeChain(table);
  }
  return tableChains[table];
}

const mockFrom = vi.fn((table: string) => getTableChain(table));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: mockFrom,
      auth: { getUser: vi.fn(() => Promise.resolve({ data: { user: { id: "admin-1" } } })) },
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

vi.mock("@/lib/queries", () => ({
  listProfiles: vi.fn((_supabase: unknown, _filters: unknown, _fields: string) => {
    // Return a chainable mock that resolves to profiles select results
    const chain = getTableChain("profiles");
    return chain;
  }),
  getProfileById: vi.fn(() => Promise.resolve({ data: { id: "admin-1" } })),
  PROFILE_FIELDS: {
    forEmail: "id, name, first_name, last_name, email",
    summary: "id, name, email, role, status",
    full: "*",
  },
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-1" })),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@/lib/contracts", () => ({
  requires: vi.fn((condition: boolean, msg: string) => {
    if (!condition) throw new Error(msg);
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { adminEmail: vi.fn() },
}));

vi.mock("@/lib/email/resend-contacts", () => ({
  setupResendContactSync: vi.fn(() => Promise.resolve({})),
  syncAllContacts: vi.fn(() => Promise.resolve({ synced: 10, failed: 0 })),
}));

vi.mock("@/lib/email/sync-templates", () => ({
  syncTemplatesToResend: vi.fn(() => Promise.resolve({ synced: 5, failed: 0 })),
}));

vi.mock("@/lib/email/preview-config", () => ({
  EMAIL_PREVIEW_TEMPLATES: [],
}));

vi.mock("@react-email/components", () => ({
  render: vi.fn(() => Promise.resolve("<html>mock</html>")),
}));

import { getEmailPreviewHtml } from "./actions";

describe("email actions", () => {
  it("getEmailPreviewHtml returns null when template not in preview list", async () => {
    const result = await getEmailPreviewHtml("application_received");
    expect(result).toBeNull();
  });
});
