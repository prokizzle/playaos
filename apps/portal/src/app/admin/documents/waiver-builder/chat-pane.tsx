"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Send, Sparkles } from "lucide-react";

import type { useWaiverChat } from "./use-waiver-chat";

type ChatState = ReturnType<typeof useWaiverChat>;

interface ChatPaneProps {
  draftLabel: string;
  messages: ChatState["messages"];
  sendMessage: ChatState["sendMessage"];
  isLoading: boolean;
  error: ChatState["error"];
}

export function ChatPane({ draftLabel, messages, sendMessage, isLoading, error }: ChatPaneProps) {
  const [input, setInput] = useState("");

  return (
    <div className="card flex flex-col bg-base-100 shadow">
      <div className="border-base-300 border-b p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-5 w-5 text-primary" />
          AI Assistant
        </h2>
        <p className="text-base-content/60 text-xs">Describe changes and I will update the waiver</p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: "60vh" }}>
        {messages.length === 0 && (
          <p className="text-base-content/40 text-sm">
            I have loaded <strong>{draftLabel}</strong>. Tell me how you would like to customize it -- for example:
            &quot;Add a section about pets&quot; or &quot;Make the liability language stronger.&quot;
          </p>
        )}
        {messages
          .filter((m) => m.role !== "system")
          .map((msg) => {
            const text = msg.parts
              ?.filter((p): p is { type: "text"; text: string } => p.type === "text")
              .map((p) => p.text)
              .join("");
            if (!text) return null;
            return (
              <div key={msg.id} className={`chat ${msg.role === "user" ? "chat-end" : "chat-start"}`}>
                <div className={`chat-bubble ${msg.role === "user" ? "chat-bubble-primary" : ""}`}>{text}</div>
              </div>
            );
          })}
        {isLoading && (
          <div className="chat chat-start">
            <div className="chat-bubble">
              <span className="loading loading-dots loading-sm" />
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="alert alert-error mx-4 mb-2 text-sm">
          <span>AI error: {error.message ?? "Something went wrong. Please try again."}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) {
            sendMessage({ text: input });
            setInput("");
          }
        }}
        className="flex gap-2 border-base-300 border-t p-4"
      >
        <input
          type="text"
          className="input input-bordered flex-1 bg-base-200"
          placeholder="Describe changes to the waiver..."
          aria-label="Chat message"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
        />
        <Button variant="primary" type="submit" disabled={!input.trim()} loading={isLoading} aria-label="Send message">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
