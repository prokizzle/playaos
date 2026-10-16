// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UIMessageChunk } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WaiverChat } from "./waiver-chat";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const content = {
  title: "Camp agreement",
  sections: [{ id: "risk", heading: "Risk", body: "Original clause text", required: true }],
};
function streamResponse(chunks: UIMessageChunk[]) {
  return new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
  });
}
function response(toolName: string, input: Record<string, unknown>) {
  return streamResponse([
    { type: "start", messageId: crypto.randomUUID() },
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: crypto.randomUUID(), toolName, input },
    { type: "finish-step" },
    { type: "finish", finishReason: "tool-calls" },
  ]);
}
function confirmation(text = "Done") {
  return streamResponse([
    { type: "start", messageId: crypto.randomUUID() },
    { type: "start-step" },
    { type: "text-start", id: "text" },
    { type: "text-delta", id: "text", delta: text },
    { type: "text-end", id: "text" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ]);
}
function setup() {
  const publishWaiver = vi.fn().mockResolvedValue({ success: true, data: { id: "doc", version: 1 } });
  render(
    <WaiverChat
      templates={[{ slug: "standard", name: "Standard", description: "Test", category: "liability", content }]}
      vars={{ campName: "Test Camp", eventYear: 2030 }}
      actions={{ publishWaiver }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /standard/i }));
  return publishWaiver;
}
function send(text: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Chat message" }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
}
afterEach(() => vi.unstubAllGlobals());

describe("waiver chat over the real SDK transport", () => {
  it("applies SDK input to the preview and sends full clause text and completed tool results on the next turn", async () => {
    const requests: Array<{
      draft: typeof content;
      messages: Array<{ parts: Array<{ state?: string; output?: unknown }> }>;
    }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init: RequestInit) => {
        if (requests.length >= 3) throw new Error("Unexpected repeated continuation");
        requests.push(JSON.parse(String(init.body)));
        return requests.length === 1
          ? response("updateSection", { sectionId: "risk", body: "Revised clause text" })
          : confirmation();
      }),
    );
    const publish = setup();
    send("Revise the risk clause");
    await screen.findByText("Revised clause text");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
    expect(requests[0]?.draft.sections[0]?.body).toBe("Original clause text");
    await waitFor(() => expect(requests).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
    send("Explain that revision");
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests[2]?.draft.sections[0]?.body).toBe("Revised clause text");
    expect(requests[2]?.messages.flatMap((message) => message.parts)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          state: "output-available",
          output: expect.objectContaining({ sections: expect.any(Array) }),
        }),
      ]),
    );
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Publish waiver" }));
    await waitFor(() =>
      expect(publish).toHaveBeenCalledWith({
        content: expect.objectContaining({ sections: [expect.objectContaining({ body: "Revised clause text" })] }),
      }),
    );
  });

  it("keeps publishing disabled while a generation is pending", async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              resolveFetch = resolve;
            }),
        )
        .mockImplementation(async () => confirmation()),
    );
    setup();
    send("Change the title");
    await waitFor(() => expect(screen.getByRole("button", { name: "Publish waiver" })).toBeDisabled());
    resolveFetch?.(response("setTitle", { title: "New agreement" }));
    await screen.findByRole("heading", { name: "New agreement" });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  });
});

it("continues after applying a tool so the assistant can confirm the actual updated draft", async () => {
  const requests: Array<{ draft: typeof content }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init: RequestInit) => {
      if (requests.length >= 3) throw new Error("Unexpected repeated continuation");
      requests.push(JSON.parse(String(init.body)));
      if (requests.length === 1) return response("updateSection", { sectionId: "risk", body: "Confirmed clause" });
      return confirmation("The clause was updated.");
    }),
  );
  setup();
  send("Update and confirm");
  await screen.findByText("The clause was updated.");
  expect(requests).toHaveLength(2);
  expect(requests[1]?.draft.sections[0]?.body).toBe("Confirmed clause");
});

it("shows a failed edit without changing the preview or repeatedly retrying the model", async () => {
  const fetch = vi
    .fn()
    .mockImplementationOnce(async () => response("updateSection", { sectionId: "nonexistent", body: "Wrong clause" }))
    .mockRejectedValue(new Error("Unexpected retry"));
  vi.stubGlobal("fetch", fetch);
  setup();
  send("Revise the clause");
  expect(await screen.findByRole("alert")).toHaveTextContent("Section not found");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Original clause text")).toBeInTheDocument();
});

it("bounds automatic editing to five model steps per user message", async () => {
  let calls = 0;
  const fetch = vi.fn(async () => {
    calls++;
    if (calls > 6) throw new Error("Unbounded continuation");
    return response("setTitle", { title: `Revision ${calls}` });
  });
  vi.stubGlobal("fetch", fetch);
  setup();
  send("Revise the title");
  await screen.findByRole("heading", { name: "Revision 5" });
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("keeps a failed edit visible when a later tool in the same response succeeds", async () => {
  const fetch = vi
    .fn()
    .mockImplementationOnce(async () =>
      streamResponse([
        { type: "start", messageId: "mixed" },
        { type: "start-step" },
        {
          type: "tool-input-available",
          toolCallId: "bad",
          toolName: "updateSection",
          input: { sectionId: "missing", body: "Wrong" },
        },
        { type: "tool-input-available", toolCallId: "good", toolName: "setTitle", input: { title: "Valid title" } },
        { type: "finish-step" },
        { type: "finish", finishReason: "tool-calls" },
      ]),
    )
    .mockRejectedValue(new Error("Unexpected retry"));
  vi.stubGlobal("fetch", fetch);
  setup();
  send("Change the clause and title");
  await screen.findByRole("heading", { name: "Valid title" });
  expect(screen.getByRole("alert")).toHaveTextContent("Section not found");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("surfaces server-rejected tool input and clears that failure when a new user turn succeeds", async () => {
  const fetch = vi
    .fn()
    .mockImplementationOnce(async () =>
      streamResponse([
        { type: "start", messageId: "rejected" },
        { type: "start-step" },
        {
          type: "tool-input-error",
          toolCallId: "invalid",
          toolName: "addSection",
          input: { heading: "Pets" },
          errorText: "A section body is required",
        },
        { type: "finish-step" },
        { type: "finish", finishReason: "tool-calls" },
      ]),
    )
    .mockImplementationOnce(async () => response("updateSection", { sectionId: "risk", body: "Corrected clause" }))
    .mockImplementationOnce(async () => confirmation("The corrected edit was applied."))
    .mockRejectedValue(new Error("Unexpected retry"));
  vi.stubGlobal("fetch", fetch);
  setup();
  send("Add a pets section");
  expect(await screen.findByRole("alert")).toHaveTextContent("A section body is required");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Original clause text")).toBeInTheDocument();
  send("Revise the existing clause instead");
  await screen.findByText("The corrected edit was applied.");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Chat message" })).toBeEnabled());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("Corrected clause")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(3);
});
