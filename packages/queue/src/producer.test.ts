import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.hoisted ensures mocks are defined before vi.mock factory executes —
// vi.mock is hoisted to the top of the file and would otherwise see undefined.
const { mockRpc, mockClient } = vi.hoisted(() => {
  const rpc = vi.fn().mockResolvedValue({ data: 1, error: null });
  return { mockRpc: rpc, mockClient: { rpc } };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => mockClient),
}));

import { enqueue } from "./producer";
import type { EmailQueuePayload, PushQueuePayload } from "./types";

describe("enqueue", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    mockRpc.mockClear();
    mockRpc.mockResolvedValue({ data: 1, error: null });
  });

  it("calls pgmq.send via Supabase RPC with correct args", async () => {
    const payload: PushQueuePayload = {
      type: "push",
      orgId: "11111111-1111-4111-8111-111111111111",
      title: "Test",
      body: "Hello",
      category: "test",
      role: "member",
      retryCount: 0,
    };

    const result = await enqueue("push", payload);

    expect(mockRpc).toHaveBeenCalledWith("pgmq_send", {
      queue_name: "playaos_push_queue",
      message: payload,
    });
    expect(result).toEqual({ msgId: 1 });
  });

  it("throws on Supabase RPC error", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "queue not found" } });

    const payload: EmailQueuePayload = {
      type: "email",
      to: "test@example.com",
      subject: "Test",
      emailType: "transactional",
      html: "<p>Hello</p>",
      from: "noreply@example.com",
      orgId: "org-1",
      retryCount: 0,
    };
    await expect(enqueue("email", payload)).rejects.toThrow("queue not found");
  });

  it("refuses new email queue messages in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";
    const payload: EmailQueuePayload = {
      type: "email",
      to: "test@example.com",
      subject: "Test",
      emailType: "transactional",
      html: "<p>Hello</p>",
      from: "noreply@example.com",
      orgId: "org-1",
      retryCount: 0,
    };

    await expect(enqueue("email", payload)).rejects.toThrow("Email queueing is disabled in demo mode");
    expect(mockRpc).not.toHaveBeenCalled();
    delete process.env.PLAYAOS_DEMO_MODE;
  });

  it("rejects a payload that fails its schema before hitting the queue", async () => {
    // Missing required `to`/`html`/`from` — must fail fast at enqueue, not silently in the worker.
    const bad = { type: "email", subject: "x", orgId: "org-1", retryCount: 0 } as unknown as EmailQueuePayload;

    await expect(enqueue("email", bad)).rejects.toThrow(/invalid.*email.*payload/i);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("rejects a payload whose type does not match the target queue", async () => {
    // A well-formed push payload sent to the email queue must be rejected.
    const push: PushQueuePayload = {
      type: "push",
      orgId: "11111111-1111-4111-8111-111111111111",
      title: "T",
      body: "B",
      category: "c",
      retryCount: 0,
    };

    await expect(enqueue("email", push as unknown as EmailQueuePayload)).rejects.toThrow(/invalid/i);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("enqueues a valid email payload after validation", async () => {
    const payload: EmailQueuePayload = {
      type: "email",
      to: "test@example.com",
      subject: "Test",
      emailType: "transactional",
      html: "<p>Hello</p>",
      from: "noreply@example.com",
      orgId: "org-1",
      retryCount: 0,
    };

    const result = await enqueue("email", payload);

    expect(mockRpc).toHaveBeenCalledWith("pgmq_send", { queue_name: "playaos_email_queue", message: payload });
    expect(result).toEqual({ msgId: 1 });
  });
});
