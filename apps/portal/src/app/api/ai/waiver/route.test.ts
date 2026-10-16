import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockStreamText, mockConvert } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockStreamText: vi.fn(),
  mockConvert: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
}));

vi.mock("ai", () => ({
  convertToModelMessages: mockConvert,
  gateway: (id: string) => id,
  generateText: vi.fn(),
  stepCountIs: (n: number) => n,
  streamText: mockStreamText,
  tool: (def: unknown) => def,
}));

import { GATEWAY_PROVIDER_OPTIONS } from "@playa-os/portal-data/ai";

import { POST } from "./route";

describe("POST /api/ai/waiver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockConvert.mockResolvedValue([]);
    mockStreamText.mockReturnValue({
      toUIMessageStreamResponse: () => new Response("ok"),
    });
  });

  it("routes the waiver model through reasoning-honoring gateway order", async () => {
    const request = new Request("http://localhost/api/ai/waiver", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", parts: [{ type: "text", text: "hello" }] }],
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(mockStreamText).toHaveBeenCalledTimes(1);
    const args = mockStreamText.mock.calls[0]?.[0] as { providerOptions: typeof GATEWAY_PROVIDER_OPTIONS };
    expect(args.providerOptions).toEqual(GATEWAY_PROVIDER_OPTIONS);
    expect(args.providerOptions.gateway.order).toEqual(["anthropic", "vertex", "bedrock"]);
  });

  it("includes existing clause bodies in the model context", async () => {
    await POST(
      new Request("http://localhost/api/ai/waiver", {
        method: "POST",
        body: JSON.stringify({
          messages: [{ role: "user", parts: [{ type: "text", text: "Revise this" }] }],
          draft: {
            title: "Test",
            sections: [{ id: "risk", heading: "Risk", body: "Original clause text", required: true }],
          },
        }),
      }),
    );
    expect(mockStreamText.mock.calls.at(-1)?.[0].system).toContain("Original clause text");
  });
});
