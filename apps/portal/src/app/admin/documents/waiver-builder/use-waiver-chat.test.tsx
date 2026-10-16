// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { mockUseChat, mockOutput, mockLogError } = vi.hoisted(() => ({
  mockUseChat: vi.fn(),
  mockOutput: vi.fn(),
  mockLogError: vi.fn(),
}));
vi.mock("@ai-sdk/react", () => ({ useChat: mockUseChat }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mockLogError }));
vi.mock("ai", () => ({ DefaultChatTransport: vi.fn(), lastAssistantMessageIsCompleteWithToolCalls: vi.fn() }));

import { useWaiverChat } from "./use-waiver-chat";

// Fault injection at the SDK output writer: transport/preview behavior is covered by the real SDK integration tests.
describe("tool output write failures", () => {
  it.each([false, true])("logs rejected result writes when the edit failed=%s", async (editFailed) => {
    mockLogError.mockClear();
    const failure = new Error("SDK result write failed");
    mockOutput.mockRejectedValue(failure);
    mockUseChat.mockReturnValue({ messages: [], sendMessage: vi.fn(), status: "ready", addToolOutput: mockOutput });
    const draft = { title: "Waiver", sections: [] };
    renderHook(() =>
      useWaiverChat({
        draft,
        applyToolCall: () => {
          if (editFailed) throw new Error("Edit failed");
          return draft;
        },
      }),
    );
    const options = mockUseChat.mock.calls.at(-1)?.[0] as {
      onToolCall: (event: {
        toolCall: { toolName: string; toolCallId: string; input: Record<string, unknown> };
      }) => void;
    };
    act(() =>
      options.onToolCall({ toolCall: { toolName: "setTitle", toolCallId: "call", input: { title: "Waiver" } } }),
    );
    await waitFor(() => expect(mockLogError).toHaveBeenCalledWith(failure, { action: "waiver-chat/tool-output" }));
  });
});

it("accepts the SDK's synchronous result writer", () => {
  mockLogError.mockClear();
  mockOutput.mockReturnValue(undefined);
  mockUseChat.mockReturnValue({ messages: [], sendMessage: vi.fn(), status: "ready", addToolOutput: mockOutput });
  const draft = { title: "Waiver", sections: [] };
  renderHook(() => useWaiverChat({ draft, applyToolCall: () => draft }));
  const options = mockUseChat.mock.calls.at(-1)?.[0] as {
    onToolCall: (event: { toolCall: { toolName: string; toolCallId: string; input: Record<string, unknown> } }) => void;
  };
  expect(() =>
    act(() =>
      options.onToolCall({ toolCall: { toolName: "setTitle", toolCallId: "call", input: { title: "Waiver" } } }),
    ),
  ).not.toThrow();
  expect(mockLogError).not.toHaveBeenCalled();
});
