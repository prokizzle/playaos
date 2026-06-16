"use client";

import { useChat } from "@ai-sdk/react";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { DefaultChatTransport } from "ai";

import { toolCallArgs } from "./waiver-chat-selectors";
import type { WaiverToolArgs } from "./waiver-chat-types";

interface UseWaiverChatArgs {
  draft: WaiverContent | null;
  applyToolCall: (toolName: string, args: WaiverToolArgs) => void;
}

/** Wires the AI SDK chat transport, forwarding tool calls into the draft reducer. */
export function useWaiverChat({ draft, applyToolCall }: UseWaiverChatArgs) {
  const { messages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/ai/waiver",
      prepareSendMessagesRequest: ({ messages }) => ({
        body: {
          messages,
          draft: draft
            ? {
                title: draft.title,
                sections: draft.sections.map((section) => ({
                  id: section.id,
                  heading: section.heading,
                  required: section.required,
                })),
              }
            : null,
        },
      }),
    }),
    onToolCall: ({ toolCall }) => {
      applyToolCall(toolCall.toolName, toolCallArgs(toolCall));
    },
    onError: (error) => {
      logError(error, { action: "waiver-chat" });
    },
  });

  const isLoading = status === "streaming" || status === "submitted";

  return { messages, sendMessage, isLoading, error };
}
