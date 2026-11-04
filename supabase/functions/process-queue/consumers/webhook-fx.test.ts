// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { insert, from } = vi.hoisted(() => {
  const insert = vi.fn();
  return { insert, from: vi.fn(() => ({ insert })) };
});

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: vi.fn(() => ({ from })),
}));

import { processWebhookFxMessage } from "./webhook-fx";

describe("processWebhookFxMessage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("Deno", {
      env: {
        get: (key: string) =>
          ({
            PLAYAOS_DEMO_MODE: "1",
            SUPABASE_URL: "https://demo.supabase.test",
            SUPABASE_SERVICE_ROLE_KEY: "demo-service-key",
          })[key],
      },
    });
  });

  it("records the in-app payment notification without calling Resend in demo mode", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    insert.mockResolvedValue({ error: null });

    await processWebhookFxMessage({
      recipientId: "profile-1",
      recipientEmail: "volunteer@example.test",
      recipientName: "Juniper Vale",
      payerAmount: 25,
      isDonationOnly: false,
      hasPaidDues: true,
      portalUrl: "https://demo-camp-ember.playaos.demo/member",
      orgId: "org-1",
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledWith("notification_log");
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_ids: ["profile-1"], category: "payment_confirmation", org_id: "org-1" }),
    );
  });

  it("retries when the notification fails after demo email is suppressed", async () => {
    insert.mockResolvedValue({ error: { message: "database unavailable" } });

    await expect(
      processWebhookFxMessage({
        recipientId: "profile-1",
        recipientEmail: "volunteer@example.test",
        recipientName: "Juniper Vale",
        payerAmount: 25,
        isDonationOnly: false,
        hasPaidDues: true,
        portalUrl: "https://demo-camp-ember.playaos.demo/member",
        orgId: "org-1",
      }),
    ).rejects.toThrow(
      "All side effects failed: Notification log failed: database unavailable",
    );
  });
});
