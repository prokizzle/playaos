"use client";

import { useRef, useState } from "react";

import { useChat } from "@ai-sdk/react";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";

import { toolCallArgs } from "./waiver-chat-selectors";
import type { WaiverToolArgs } from "./waiver-chat-types";

interface UseWaiverChatArgs {
  draft: WaiverContent | null;
  applyToolCall: (toolName: string, args: WaiverToolArgs) => WaiverContent;
}

/** Wires the AI SDK chat transport, forwarding tool calls into the draft reducer. */
export function useWaiverChat({ draft, applyToolCall }: UseWaiverChatArgs) {
  const requestCount = useRef(0);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [toolError, setToolError] = useState<Error | null>(null);
  const { messages, sendMessage, status, error, addToolOutput } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/ai/waiver",
      prepareSendMessagesRequest: ({ messages }) => {
        requestCount.current++;
        return {
          body: {
            messages,
            draft: draftRef.current,
          },
        };
      },
    }),
    sendAutomaticallyWhen: ({ messages }) => {
      const currentTurn = messages.slice(messages.findLastIndex((message) => message.role === "user") + 1);
      const parts = currentTurn.flatMap((message) => message.parts);
      return (
        requestCount.current < 5 &&
        !parts.some((part) => "state" in part && part.state === "output-error") &&
        lastAssistantMessageIsCompleteWithToolCalls({ messages })
      );
    },
    onToolCall: ({ toolCall }) => {
      try {
        const updatedDraft = applyToolCall(toolCall.toolName, toolCallArgs(toolCall));
        draftRef.current = updatedDraft;
        void Promise.resolve(
          addToolOutput({ tool: toolCall.toolName, toolCallId: toolCall.toolCallId, output: updatedDraft }),
        ).catch((error: unknown) => logError(error, { action: "waiver-chat/tool-output" }));
      } catch (cause) {
        const failure = cause instanceof Error ? cause : new Error("Unable to apply waiver edit");
        setToolError(failure);
        void Promise.resolve(
          addToolOutput({
            tool: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            state: "output-error",
            errorText: failure.message,
          }),
        ).catch((error: unknown) => logError(error, { action: "waiver-chat/tool-output" }));
      }
    },
    onError: (error) => {
      logError(error, { action: "waiver-chat" });
    },
  });

  const isLoading = status === "streaming" || status === "submitted";
  const failedTool = messages
    .slice(messages.findLastIndex((message) => message.role === "user") + 1)
    .flatMap((message) => message.parts)
    .find((part) => "state" in part && part.state === "output-error");
  const streamError =
    failedTool && "errorText" in failedTool && typeof failedTool.errorText === "string"
      ? new Error(failedTool.errorText)
      : undefined;

  return {
    messages,
    sendMessage: (...args: Parameters<typeof sendMessage>) => {
      requestCount.current = 0;
      setToolError(null);
      return sendMessage(...args);
    },
    isLoading,
    error: toolError ?? error ?? streamError,
  };
}
