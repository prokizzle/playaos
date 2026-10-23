import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ single: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ single: m.single }) }),
      update: (values: unknown) => ({ eq: () => m.update(values) }),
    }),
  }),
}));

const { buildPushPreferences, PushPreferencesNotFound } = await import("./push-preferences");
const legacy = () => buildPushPreferences(() => ({}) as never, "legacy");

describe("legacy push preferences", () => {
  beforeEach(() => {
    m.single.mockReset();
    m.update.mockReset();
    m.update.mockResolvedValue({ error: null });
  });

  it("merges the update into the stored preferences", async () => {
    m.single.mockResolvedValue({ data: { push_notification_prefs: { event_updates: false } }, error: null });
    const result = await legacy().updatePush("user-1", { shift_reminders: false });
    expect(result).toMatchObject({ event_updates: false, shift_reminders: false, camp_announcements: true });
    expect(m.update).toHaveBeenCalledWith({ push_notification_prefs: result });
  });

  it("refuses to write when the profile read fails, instead of resetting other preferences", async () => {
    m.single.mockResolvedValue({ data: null, error: { code: "PGRST116", message: "No rows found" } });
    await expect(legacy().updatePush("user-1", { shift_reminders: false })).rejects.toBeInstanceOf(
      PushPreferencesNotFound,
    );
    expect(m.update).not.toHaveBeenCalled();
  });
});
