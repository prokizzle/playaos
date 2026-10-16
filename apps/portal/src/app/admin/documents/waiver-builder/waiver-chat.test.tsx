// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WaiverChat } from "./waiver-chat";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

vi.mock("@ai-sdk/react", () => ({
  useChat: () => ({
    messages: [],
    sendMessage: vi.fn(),
    status: "ready",
    error: null,
  }),
}));

vi.mock("ai", () => ({
  DefaultChatTransport: vi.fn(),
  lastAssistantMessageIsCompleteWithToolCalls: vi.fn().mockReturnValue(false),
}));

const VALID_CONTENT: WaiverContent = {
  title: "2026 Camp Waiver",
  sections: [{ id: "s1", heading: "Risk", body: "I understand.", required: true }],
};

beforeEach(() => {
  push.mockClear();
});

function renderWaiverChat({
  content = VALID_CONTENT,
  publishWaiver = vi
    .fn<(input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>>()
    .mockResolvedValue({
      success: true,
      data: { id: "doc-1", version: 1 },
    }),
}: {
  content?: WaiverContent;
  publishWaiver?: (input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>;
} = {}) {
  render(
    <WaiverChat
      templates={[
        {
          slug: "standard",
          name: "Standard",
          description: "Standard waiver",
          category: "liability",
          content,
        },
      ]}
      vars={{ campName: "Test", eventYear: 2030 }}
      actions={{ publishWaiver }}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: /standard/i }));
  return { publishWaiver };
}

describe("WaiverChat publish", () => {
  it("enables publish for a titled draft with sections and navigates after success", async () => {
    const { publishWaiver } = renderWaiverChat();

    const button = screen.getByRole("button", { name: /publish waiver/i });
    expect(button).toBeEnabled();

    fireEvent.click(button);

    await waitFor(() => {
      expect(publishWaiver).toHaveBeenCalledWith({ content: VALID_CONTENT });
      expect(push).toHaveBeenCalledWith("/admin/documents/doc-1");
    });
  });

  it("disables publish when the draft has no sections", () => {
    renderWaiverChat({ content: { title: "Incomplete Waiver", sections: [] } });

    expect(screen.getByRole("button", { name: /publish waiver/i })).toBeDisabled();
  });

  it("shows the server action error and does not navigate", async () => {
    const publishWaiver = vi
      .fn<(input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>>()
      .mockResolvedValue({ success: false, error: "Invalid waiver", code: "VALIDATION" });

    renderWaiverChat({ publishWaiver });

    fireEvent.click(screen.getByRole("button", { name: /publish waiver/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid waiver");
    expect(push).not.toHaveBeenCalled();
  });
});
