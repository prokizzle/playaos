// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { insert, from } = vi.hoisted(() => {
  const insert = vi.fn();
  return { insert, from: vi.fn(() => ({ insert })) };
});

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: vi.fn(() => ({ from })),
}));

import { processWebhookFxMessage } from "./webhook-fx";

describe("processWebhookFxMessage", () => {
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
