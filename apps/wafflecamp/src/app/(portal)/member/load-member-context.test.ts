import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted mocks ───────────────────────────────────────────────────────────

const { mockLoadContractSections } = vi.hoisted(() => ({
  mockLoadContractSections: vi.fn(),
}));

vi.mock("@/lib/documents/section-loader", () => ({
  loadContractSectionsForDocuments: (...args: unknown[]) => mockLoadContractSections(...args),
}));

import { loadMemberContext } from "./load-member-context";

// ── Supabase client mock ────────────────────────────────────────────────────

interface QueueResult {
  data: unknown;
  error: unknown;
}

interface MockState {
  profiles: QueueResult[];
  member_camp_years: QueueResult[];
  shelters: QueueResult[];
  shelter_assignments: QueueResult[];
  documents: QueueResult[];
  document_signatures: QueueResult[];
}

function makeState(overrides: Partial<MockState> = {}): MockState {
  return {
    profiles: [{ data: { name: "Alice", email: "a@x", role: "member" }, error: null }],
    member_camp_years: [{ data: { attendance_response: "attending" }, error: null }],
    shelters: [{ data: [{ id: "shelter-1" }], error: null }],
    shelter_assignments: [{ data: { id: "assign-1" }, error: null }],
    documents: [{ data: [], error: null }],
    document_signatures: [{ data: [], error: null }],
    ...overrides,
  };
}

function makeSupabase(state: MockState) {
  const fromMock = vi.fn((table: keyof MockState) => {
    const queue = state[table];
    const next = (): QueueResult =>
      queue && queue.length > 0 ? (queue.shift() as QueueResult) : { data: null, error: null };

    // Each chain method returns the chain; .single/.maybeSingle terminate.
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.in = vi.fn(() => chain);
    chain.order = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.single = vi.fn(() => Promise.resolve(next()));
    chain.maybeSingle = vi.fn(() => Promise.resolve(next()));
    // Some chains terminate at .order or .eq with the unawaited promise — make them thenable too.
    // biome-ignore lint/suspicious/noThenProperty: mock thenable to mirror Supabase chainables
    chain.then = (resolve: (v: unknown) => void) => resolve(next());
    return chain;
  });
  return { from: fromMock } as unknown as Parameters<typeof loadMemberContext>[0];
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("loadMemberContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadContractSections.mockResolvedValue({
      sectionsByDoc: new Map(),
      template: {},
      missingSectionDocs: [],
      docsRequiringSections: [],
    });
  });

  it("returns full context for an attending member with no unsigned docs", async () => {
    const state = makeState();
    const ctx = await loadMemberContext(makeSupabase(state), "user-1", 2026);

    expect(ctx.profile).toEqual({ name: "Alice", email: "a@x", role: "member" });
    expect(ctx.campYear).toEqual({ attendance_response: "attending" });
    expect(ctx.shelterAssignmentData).toEqual({ id: "assign-1" });
    expect(ctx.unsignedDocs).toEqual([]);
    expect(ctx.brokenDocCount).toBe(0);
    expect(ctx.errors).toEqual({ profile: null, campYear: null, shelterIds: null, shelterAssignment: null });
  });

  it("captures non-blocking query errors instead of throwing", async () => {
    const profileError = { message: "rls denied" };
    const ctx = await loadMemberContext(
      makeSupabase(
        makeState({
          profiles: [{ data: null, error: profileError }],
        }),
      ),
      "user-1",
      2026,
    );

    expect(ctx.profile).toBeNull();
    expect(ctx.errors.profile).toEqual(profileError);
    // Other queries still ran and returned data — page can still render.
    expect(ctx.campYear).toEqual({ attendance_response: "attending" });
  });

  it("skips the document fetch entirely for not_attending members", async () => {
    const state = makeState({
      member_camp_years: [{ data: { attendance_response: "not_attending" }, error: null }],
    });
    const supabase = makeSupabase(state);

    const ctx = await loadMemberContext(supabase, "user-1", 2026);

    expect(ctx.unsignedDocs).toEqual([]);
    // Documents and signatures tables must NOT be queried for not_attending members.
    const fromCalls = (supabase.from as ReturnType<typeof vi.fn>).mock.calls.map((c: unknown[]) => c[0]);
    expect(fromCalls).not.toContain("documents");
    expect(fromCalls).not.toContain("document_signatures");
    // section-loader also must not be called.
    expect(mockLoadContractSections).not.toHaveBeenCalled();
  });

  it("filters broken docs out of unsignedDocs and surfaces the count", async () => {
    const state = makeState({
      documents: [
        {
          data: [
            {
              id: "doc-good",
              name: "Good",
              description: null,
              html_content: "<p>hi</p>",
              file_path: null,
              external_url: null,
            },
            {
              id: "doc-broken",
              name: "Broken",
              description: null,
              html_content: null,
              file_path: null,
              external_url: null,
            },
          ],
          error: null,
        },
      ],
      document_signatures: [{ data: [], error: null }],
    });
    mockLoadContractSections.mockResolvedValueOnce({
      sectionsByDoc: new Map(),
      template: {},
      docsRequiringSections: [{ id: "doc-broken" }],
      missingSectionDocs: [{ id: "doc-broken" }],
    });

    const ctx = await loadMemberContext(makeSupabase(state), "user-1", 2026);

    expect(ctx.unsignedDocs).toHaveLength(1);
    expect(ctx.unsignedDocs[0].id).toBe("doc-good");
    expect(ctx.brokenDocCount).toBe(1);
  });

  it("throws when required documents fetch fails (gate cannot render)", async () => {
    const state = makeState({
      documents: [{ data: null, error: { message: "permission denied" } }],
      document_signatures: [{ data: [], error: null }],
    });

    await expect(loadMemberContext(makeSupabase(state), "user-1", 2026)).rejects.toThrow(
      "Failed to load required documents",
    );
  });
});
