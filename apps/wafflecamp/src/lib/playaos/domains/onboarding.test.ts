import type {
  OnboardingChecklistItem as ApiChecklistItem,
  MemberCustomChecklistItem as ApiCustomItem,
  OnboardingProgress as ApiProgress,
  PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildOnboardingDomain } from "./onboarding";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const CATEGORY = { id: "cat-1", name: "Paperwork", sortOrder: 0 };

const API_ITEM: ApiChecklistItem = {
  id: "item-1",
  orgId: "org-1",
  name: "Sign waiver",
  notes: null,
  priority: "must",
  firstTimerOnly: false,
  sortOrder: 0,
  category: CATEGORY,
};

const API_FIRST_TIMER_ITEM: ApiChecklistItem = {
  ...API_ITEM,
  id: "item-2",
  name: "Get a bike",
  firstTimerOnly: true,
};

const API_PROGRESS: ApiProgress = {
  id: "p1",
  orgId: "org-1",
  userId: "u1",
  itemId: "item-1",
  year: 2026,
  eventId: null,
  completed: true,
};

const API_CUSTOM: ApiCustomItem = {
  id: "custom-1",
  orgId: "org-1",
  userId: "u1",
  categoryId: "cat-1",
  name: "Buy goggles",
  completed: false,
  year: 2026,
  eventId: null,
};

function page<T>(data: T[]): Promise<{ data: T[]; nextCursor: string | null }> {
  return Promise.resolve({ data, nextCursor: null });
}

function fakeClient(client: {
  checklist?: () => Promise<{ data: ApiChecklistItem[]; nextCursor: string | null }>;
  progress?: () => Promise<{ data: ApiProgress[]; nextCursor: string | null }>;
  customItems?: () => Promise<{ data: ApiCustomItem[]; nextCursor: string | null }>;
}): () => PlayaOSClient {
  return () => ({ onboarding: client }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("onboarding domain — playaos backend (PLA-1340)", () => {
  it("combines template, progress and custom items and derives categories", async () => {
    const domain = buildOnboardingDomain(
      fakeClient({
        checklist: () => page([API_ITEM]),
        progress: () => page([API_PROGRESS]),
        customItems: () => page([API_CUSTOM]),
      }),
      "playaos",
    );

    const result = await domain.getChecklist({ isFirstTimer: true, year: 2026 });

    expect(result.categories).toEqual([{ id: "cat-1", name: "Paperwork" }]);
    expect(result.items).toEqual([
      {
        id: "item-1",
        category_id: "cat-1",
        name: "Sign waiver",
        notes: null,
        priority: "must",
        first_timer_only: false,
        completed: true,
        isCustom: false,
      },
      {
        id: "custom-1",
        category_id: "cat-1",
        name: "Buy goggles",
        notes: null,
        priority: null,
        first_timer_only: false,
        completed: false,
        isCustom: true,
      },
    ]);
  });

  it("drops first-timer-only template items for returning members", async () => {
    const domain = buildOnboardingDomain(
      fakeClient({
        checklist: () => page([API_ITEM, API_FIRST_TIMER_ITEM]),
        progress: () => page([]),
        customItems: () => page([]),
      }),
      "playaos",
    );

    const result = await domain.getChecklist({ isFirstTimer: false, year: 2026 });

    expect(result.items.map((i) => i.id)).toEqual(["item-1"]);
  });

  it("keeps first-timer-only items for first-timers", async () => {
    const domain = buildOnboardingDomain(
      fakeClient({
        checklist: () => page([API_ITEM, API_FIRST_TIMER_ITEM]),
        progress: () => page([]),
        customItems: () => page([]),
      }),
      "playaos",
    );

    const result = await domain.getChecklist({ isFirstTimer: true, year: 2026 });

    expect(result.items.map((i) => i.id)).toEqual(["item-1", "item-2"]);
  });
});

describe("onboarding domain — legacy backend", () => {
  it("combines the page's four Supabase reads", async () => {
    const from = vi.fn((table: string) => {
      if (table === "checklist_categories") {
        return { select: vi.fn(() => ({ order: vi.fn(() => Promise.resolve({ data: [CATEGORY] })) })) };
      }
      if (table === "checklist_items") {
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => Promise.resolve({ data: [{ ...API_ITEM, category_id: "cat-1" }] })),
          })),
        };
      }
      if (table === "member_checklist_progress") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: [{ item_id: "item-1", completed: true }] })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => Promise.resolve({ data: [{ ...API_CUSTOM, category_id: "cat-1" }] })),
        })),
      };
    });
    mockedCreateClient.mockResolvedValue({ from } as never);
    const domain = buildOnboardingDomain(() => ({}) as PlayaOSClient, "legacy");

    const result = await domain.getChecklist({ isFirstTimer: false, year: 2026 });

    expect(result.categories).toEqual([{ id: "cat-1", name: "Paperwork" }]);
    expect(result.items.find((i) => i.id === "item-1")?.completed).toBe(true);
    expect(result.items.find((i) => i.id === "custom-1")?.isCustom).toBe(true);
  });
});

describe("onboarding writes", () => {
  it("binds checklist writes to API member and preserves selected year", async () => {
    const onboarding = {
      setProgress: vi.fn().mockResolvedValue({}),
      createCustomItem: vi.fn().mockResolvedValue({}),
      updateCustomItem: vi.fn().mockResolvedValue({}),
      deleteCustomItem: vi.fn().mockResolvedValue({}),
    };
    const domain = buildOnboardingDomain(() => ({ onboarding }) as unknown as PlayaOSClient, "playaos");
    await domain.setProgress("legacy-id", "item", true, { year: 2027 });
    await domain.createCustomItem("legacy-id", { categoryId: "cat", name: "Goggles", year: 2027 });
    await domain.updateCustomItem("legacy-id", "custom", false);
    await domain.deleteCustomItem("legacy-id", "custom");
    expect(onboarding.setProgress).toHaveBeenCalledWith("item", { completed: true, year: 2027 });
    expect(onboarding.createCustomItem).toHaveBeenCalledWith({ categoryId: "cat", name: "Goggles", year: 2027 });
    expect(onboarding.updateCustomItem).toHaveBeenCalledWith("custom", { completed: false });
    expect(onboarding.deleteCustomItem).toHaveBeenCalledWith("custom");
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });

  it("writes the undated pair as the event alone, which the write body requires; reads send the pair (r4560678056)", async () => {
    const EVENT_A = "11111111-1111-4111-8111-111111111111";
    const onboarding = {
      setProgress: vi.fn().mockResolvedValue({}),
      createCustomItem: vi.fn().mockResolvedValue({}),
      checklist: vi.fn(() => page([API_ITEM])),
      progress: vi.fn(() => page([])),
      customItems: vi.fn(() => page([])),
    };
    const domain = buildOnboardingDomain(() => ({ onboarding }) as unknown as PlayaOSClient, "playaos");
    await domain.setProgress("member", "item", true, { eventId: EVENT_A, year: 2027 });
    await domain.createCustomItem("member", { categoryId: "cat", name: "Goggles", year: 2027, eventId: EVENT_A });
    await domain.getChecklist({ isFirstTimer: true, year: 2027, eventId: EVENT_A });
    expect(onboarding.setProgress).toHaveBeenCalledWith("item", { completed: true, eventId: EVENT_A });
    expect(onboarding.createCustomItem).toHaveBeenCalledWith({ categoryId: "cat", name: "Goggles", eventId: EVENT_A });
    expect(onboarding.progress).toHaveBeenCalledWith({
      eventId: EVENT_A,
      year: 2027,
      limit: expect.any(Number),
      cursor: undefined,
    });
    expect(onboarding.customItems).toHaveBeenCalledWith({
      eventId: EVENT_A,
      year: 2027,
      limit: expect.any(Number),
      cursor: undefined,
    });
  });

  it("reads a dated event as selected, without adding a year", async () => {
    const EVENT_A = "11111111-1111-4111-8111-111111111111";
    const onboarding = {
      checklist: vi.fn(() => page([API_ITEM])),
      progress: vi.fn(() => page([])),
      customItems: vi.fn(() => page([])),
    };
    const domain = buildOnboardingDomain(() => ({ onboarding }) as unknown as PlayaOSClient, "playaos");
    await domain.getChecklist({ isFirstTimer: true, eventId: EVENT_A });
    expect(onboarding.progress).toHaveBeenCalledWith({
      eventId: EVENT_A,
      limit: expect.any(Number),
      cursor: undefined,
    });
  });

  it("scopes legacy custom writes to acting member", async () => {
    const query = { insert: vi.fn(), update: vi.fn(), delete: vi.fn(), eq: vi.fn(), upsert: vi.fn() };
    query.insert.mockResolvedValue({ error: null });
    query.update.mockReturnValue(query);
    query.delete.mockReturnValue(query);
    query.eq
      .mockImplementationOnce(() => query)
      .mockResolvedValueOnce({ error: null })
      .mockImplementationOnce(() => query)
      .mockResolvedValueOnce({ error: null });
    query.upsert.mockResolvedValue({ error: null });
    mockedCreateClient.mockResolvedValue({ from: vi.fn(() => query) } as never);
    const domain = buildOnboardingDomain(() => {
      throw new Error("REST touched");
    }, "legacy");
    await domain.createCustomItem("member", { categoryId: "cat", name: "Goggles", year: 2027 });
    await domain.updateCustomItem("member", "custom", true);
    await domain.deleteCustomItem("member", "custom");
    await domain.setProgress("member", "item", false, { year: 2027 });
    expect(query.insert).toHaveBeenCalledWith({
      user_id: "member",
      category_id: "cat",
      name: "Goggles",
      year: 2027,
      completed: false,
    });
    expect(query.eq).toHaveBeenCalledWith("user_id", "member");
    expect(query.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "member", item_id: "item", completed: false, year: 2027 }),
      { onConflict: "user_id,item_id,year" },
    );
  });
});

describe("onboarding completion state", () => {
  it("sends member-scoped profile and camp-year fields in one API operation", async () => {
    const updateOnboarding = vi.fn().mockResolvedValue({ profileId: "api-member", year: 2027 });
    const domain = buildOnboardingDomain(
      () => ({ members: { updateOnboarding } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const input = {
      firstName: "A",
      lastName: "B",
      dietaryRestrictions: ["vegan"],
      transportMode: "burner_air" as const,
      attendanceResponse: "undecided" as const,
      year: 2027,
    };
    await domain.updateState("legacy-id", input);
    expect(updateOnboarding).toHaveBeenCalledWith(input);
    expect(mockedCreateClient).not.toHaveBeenCalled();
  });
  it("writes only supplied legacy profile and year-scoped fields", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq }));
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => ({ update, upsert }));
    mockedCreateClient.mockResolvedValue({ from } as never);
    const domain = buildOnboardingDomain(() => {
      throw new Error("REST touched");
    }, "legacy");
    await domain.updateState("member", { onboardingPasswordDone: true });
    expect(update).toHaveBeenCalledWith({ onboarding_password_done: true });
    expect(upsert).not.toHaveBeenCalled();
    await domain.updateState("member", { shelterWizardDone: true, year: 2027 });
    expect(upsert).toHaveBeenCalledWith(
      { user_id: "member", year: 2027, shelter_wizard_done: true },
      { onConflict: "user_id,year" },
    );
  });
});
