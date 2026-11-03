// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClient, from } = vi.hoisted(() => {
  const from = vi.fn();
  return { from, createClient: vi.fn(() => ({ from })) };
});
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient }));

import { processAdminNotifMessage } from "./admin-notif";

const ORG = "11111111-1111-4111-8111-111111111111";
const BASE = { memberName: "Ana", memberId: "m-1", changeType: "Arrival", changeDetails: [], orgId: ORG };

function stubAdmins(admins: Array<Record<string, unknown>>) {
  const insert = vi.fn().mockResolvedValue({ error: null });
  const query = { select: () => query, eq: () => query, in: () => Promise.resolve({ data: admins, error: null }) };
  from.mockImplementation((table: string) => (table === "notification_log" ? { insert } : query));
  return insert;
}

beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: (k: string) => ({ SUPABASE_URL: "https://sb.example.co", SUPABASE_SERVICE_ROLE_KEY: "k" })[k] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("processAdminNotifMessage", () => {
  it("rejects a malformed eventId even when no admin is opted in", async () => {
    stubAdmins([]);

    await expect(processAdminNotifMessage({ ...BASE, eventId: "not-a-uuid" })).rejects.toThrow(/Invalid eventId/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("acknowledges a valid message with no opted-in admins without recording anything", async () => {
    const insert = stubAdmins([{ id: "a-1", admin_notification_prefs: { logistics: false } }]);

    await processAdminNotifMessage({ ...BASE, eventId: "33333333-3333-4333-8333-333333333333" });

    expect(insert).not.toHaveBeenCalled();
  });

  it("records the event id on the notification for opted-in admins", async () => {
    const insert = stubAdmins([{ id: "a-1", admin_notification_prefs: { logistics: true } }]);
    const eventId = "33333333-3333-4333-8333-333333333333";

    await processAdminNotifMessage({ ...BASE, eventId });

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_ids: ["a-1"], data: { eventId }, org_id: ORG }));
  });
});
