import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendKitchenBriefing } from "./send-kitchen-briefing";

const createServiceClient = vi.fn();
const createClient = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => createServiceClient(),
  createClient: () => createClient(),
}));

vi.mock("@/lib/ai", () => ({
  generateKitchenBriefing: vi.fn(async () => "Prep the waffle batter."),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn(async () => ({
    subject: "Kitchen Prep Briefing",
    baseContent: {},
    templateContent: {},
  })),
}));

vi.mock("@/lib/errors/logger", () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
}));

const sendEmail = vi.fn(async () => ({ success: true }));
vi.mock("./client", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...(args as [])),
}));

vi.mock("./templates/kitchen-briefing", () => ({
  KitchenBriefingEmail: () => null,
}));

interface TableResult {
  data: unknown;
}

/**
 * Minimal stand-in for the Supabase query builder: every filter method returns `this`,
 * and the object resolves to the configured rows when awaited.
 */
function tableStub(result: TableResult) {
  const builder: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: this intentionally mirrors Supabase's thenable query builder.
    then: (resolve: (value: TableResult) => unknown) => resolve(result),
  };
  for (const method of ["select", "eq", "not", "order", "single"]) {
    builder[method] = () => builder;
  }
  return builder;
}

describe("sendKitchenBriefing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.KITCHEN_LEAD_EMAIL = "kitchen@wafflecamp.com";
  });

  it("reads through the service client, not the session client", async () => {
    // The cron route authenticates with CRON_SECRET and carries no user session, so the
    // cookie client would read as `anon` — blocked by RLS on menu_items and, since 00292,
    // with no access to daily_headcount. Both reads would come back empty and the
    // briefing would silently skip.
    const from = vi.fn((table: string) => {
      if (table === "menu_items") {
        return tableStub({ data: [{ meal_type: "breakfast", name: "Waffles", description: null }] });
      }
      if (table === "daily_headcount") {
        return tableStub({ data: { total_present: 40, projected_present: 62, vegans: 9 } });
      }
      return tableStub({ data: [] });
    });
    createServiceClient.mockReturnValue({ from });

    const result = await sendKitchenBriefing();

    expect(createServiceClient).toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
    expect(result).toEqual({ sent: true, to: "kitchen@wafflecamp.com" });
  });

  it("briefs the kitchen with the projected headcount, not the confirmed one", async () => {
    // The dietary numbers in the prompt are scaled to projected_present, so the head
    // number has to be as well — otherwise the briefing reads as a contradiction and
    // plans the meal for fewer people than we expect to feed.
    const { generateKitchenBriefing } = await import("@/lib/ai");
    const from = vi.fn((table: string) => {
      if (table === "menu_items") {
        return tableStub({ data: [{ meal_type: "dinner", name: "Chili", description: null }] });
      }
      if (table === "daily_headcount") {
        return tableStub({ data: { total_present: 40, projected_present: 62, vegans: 9 } });
      }
      return tableStub({ data: [] });
    });
    createServiceClient.mockReturnValue({ from });

    await sendKitchenBriefing();

    expect(generateKitchenBriefing).toHaveBeenCalledWith(
      expect.objectContaining({
        headcount: expect.objectContaining({ projected_present: 62, vegans: 9 }),
      }),
    );
  });

  it("falls back to the confirmed count when no projection is published", async () => {
    const { generateKitchenBriefing } = await import("@/lib/ai");
    const from = vi.fn((table: string) => {
      if (table === "menu_items") {
        return tableStub({ data: [{ meal_type: "dinner", name: "Chili", description: null }] });
      }
      if (table === "daily_headcount") {
        return tableStub({ data: { total_present: 40, projected_present: null, vegans: 9 } });
      }
      return tableStub({ data: [] });
    });
    createServiceClient.mockReturnValue({ from });

    await sendKitchenBriefing();

    expect(generateKitchenBriefing).toHaveBeenCalledWith(
      expect.objectContaining({
        headcount: expect.objectContaining({ projected_present: 40 }),
      }),
    );
  });

  it("omits allergy buckets the view did not return, rather than reporting them as zero", async () => {
    // During a staggered deploy the code can ship before the migration, so the view has no
    // shellfish/egg/wheat columns. Defaulting those to 0 would tell the kitchen lead there
    // is nobody to plan around — a confident answer to a question we never asked.
    const { generateKitchenBriefing } = await import("@/lib/ai");
    const from = vi.fn((table: string) => {
      if (table === "menu_items") {
        return tableStub({ data: [{ meal_type: "dinner", name: "Chili", description: null }] });
      }
      if (table === "daily_headcount") {
        return tableStub({ data: { total_present: 40, projected_present: 62, vegans: 9 } });
      }
      return tableStub({ data: [] });
    });
    createServiceClient.mockReturnValue({ from });

    await sendKitchenBriefing();

    const { headcount } = vi.mocked(generateKitchenBriefing).mock.calls[0][0];
    expect(headcount.shellfish_allergies).toBeUndefined();
    expect(headcount.egg_allergies).toBeUndefined();
    expect(headcount.wheat_allergies).toBeUndefined();
    expect(headcount.other_restrictions).toBeUndefined();
  });

  it("passes a real zero through when the view reports one", async () => {
    const { generateKitchenBriefing } = await import("@/lib/ai");
    const from = vi.fn((table: string) => {
      if (table === "menu_items") {
        return tableStub({ data: [{ meal_type: "dinner", name: "Chili", description: null }] });
      }
      if (table === "daily_headcount") {
        return tableStub({
          data: {
            total_present: 40,
            projected_present: 62,
            vegans: 9,
            shellfish_allergies: 0,
            egg_allergies: 2,
            wheat_allergies: 0,
            other_restrictions: 3,
          },
        });
      }
      return tableStub({ data: [] });
    });
    createServiceClient.mockReturnValue({ from });

    await sendKitchenBriefing();

    const { headcount } = vi.mocked(generateKitchenBriefing).mock.calls[0][0];
    expect(headcount.shellfish_allergies).toBe(0);
    expect(headcount.egg_allergies).toBe(2);
    expect(headcount.other_restrictions).toBe(3);
  });

  it("skips sending when there is no menu for today", async () => {
    const from = vi.fn(() => tableStub({ data: [] }));
    createServiceClient.mockReturnValue({ from });

    const result = await sendKitchenBriefing();

    expect(result).toEqual({ sent: false, reason: "no_menu" });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
