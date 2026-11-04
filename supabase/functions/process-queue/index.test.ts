// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUEUE_CLASSIFICATION } from "./demo-suppression";

const { consumers, rpc } = vi.hoisted(() => ({
  consumers: {
    email: vi.fn(),
    push: vi.fn(),
    webhook_side_effects: vi.fn(),
    admin_notification: vi.fn(),
    document_signing: vi.fn(),
    outbound_webhook: vi.fn(),
    givebutter_refund: vi.fn(),
    givebutter_replay: vi.fn(),
    givebutter_orphan_cleanup: vi.fn(),
    givebutter_discount_cleanup: vi.fn(),
    photo_export: vi.fn(),
    broadcast_preparation: vi.fn(),
  },
  rpc: vi.fn(),
}));

vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => ({ rpc }) }));
vi.mock("./consumers/email.ts", () => ({ processEmailMessage: consumers.email }));
vi.mock("./consumers/push.ts", () => ({ processPushMessage: consumers.push }));
vi.mock("./consumers/webhook-fx.ts", () => ({ processWebhookFxMessage: consumers.webhook_side_effects }));
vi.mock("./consumers/admin-notif.ts", () => ({ processAdminNotifMessage: consumers.admin_notification }));
vi.mock("./consumers/document-signing.ts", () => ({ processDocumentSigningMessage: consumers.document_signing }));
vi.mock("./consumers/outbound-webhook.ts", () => ({ processOutboundWebhookMessage: consumers.outbound_webhook }));
vi.mock("./consumers/givebutter-refund.ts", () => ({ processGivebutterRefundMessage: consumers.givebutter_refund }));
vi.mock("./consumers/givebutter-replay.ts", () => ({ processGivebutterReplayMessage: consumers.givebutter_replay }));
vi.mock("./consumers/givebutter-orphan-cleanup.ts", () => ({
  processGivebutterOrphanCleanupMessage: consumers.givebutter_orphan_cleanup,
}));
vi.mock("./consumers/givebutter-discount-cleanup.ts", () => ({
  processGivebutterDiscountCleanupMessage: consumers.givebutter_discount_cleanup,
}));
vi.mock("./consumers/photo-export.ts", () => ({ processPhotoExportMessage: consumers.photo_export }));
vi.mock("./consumers/broadcast-preparation.ts", () => ({
  processBroadcastPreparationMessage: consumers.broadcast_preparation,
}));

const KEY = "worker-key";
const env: Record<string, string | undefined> = {};
let handler: (req: Request) => Promise<Response>;

function invoke(queue: string) {
  return handler(
    new Request("http://worker", { method: "POST", headers: { apikey: KEY }, body: JSON.stringify({ queue }) }),
  );
}

beforeEach(async () => {
  vi.resetModules();
  Object.assign(env, {
    QUEUE_WORKER_KEY: KEY,
    SUPABASE_URL: "https://sb.example.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role",
    PLAYAOS_DEMO_MODE: undefined,
  });
  rpc.mockReset();
  rpc.mockImplementation(async (fn: string) =>
    fn === "pgmq_read"
      ? { data: [{ msg_id: 7, read_ct: 1, enqueued_at: "", vt: "", message: { orgId: "org" } }], error: null }
      : { data: true, error: null },
  );
  for (const consumer of Object.values(consumers)) consumer.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("Deno", {
    env: { get: (k: string) => env[k] },
    serve: (fn: typeof handler) => {
      handler = fn;
    },
  });
  await import("./index.ts");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const queuesOf = (kind: "external" | "internal") =>
  Object.entries(QUEUE_CLASSIFICATION)
    .filter(([, k]) => k === kind)
    .map(([queue]) => queue as keyof typeof consumers);

describe("process-queue dispatch in demo mode", () => {
  it.each(queuesOf("external"))("acknowledges a demo %s message without running any consumer", async (queue) => {
    env.PLAYAOS_DEMO_MODE = "1";

    const res = await invoke(queue);

    await expect(res.json()).resolves.toEqual({ processed: 1, failed: 0, deferred: 0 });
    for (const consumer of Object.values(consumers)) expect(consumer).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("pgmq_delete", expect.objectContaining({ msg_id: 7 }));
  });

  it.each(queuesOf("internal"))("still runs the internal %s consumer in demo mode", async (queue) => {
    env.PLAYAOS_DEMO_MODE = "1";

    await invoke(queue);

    expect(consumers[queue]).toHaveBeenCalledOnce();
  });

  it("dispatches external consumers outside demo mode", async () => {
    await invoke("email");

    expect(consumers.email).toHaveBeenCalledOnce();
  });
});
