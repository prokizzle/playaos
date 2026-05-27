"use client";

import { useCallback, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { useChat } from "@ai-sdk/react";
import type { WaiverContent, WaiverSection } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { DefaultChatTransport } from "ai";
import { FileText, Send, Sparkles } from "lucide-react";

import { WaiverRenderer } from "@/components/documents/waiver-renderer";

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  category: string;
  content: WaiverContent;
}

interface WaiverChatActions {
  publishWaiver: (input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>;
}

interface WaiverChatProps {
  templates: TemplateSummary[];
  actions: WaiverChatActions;
}

export function WaiverChat({ templates, actions }: WaiverChatProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<WaiverContent | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [isPublishing, startPublish] = useTransition();
  const selectedTemplateName = selectedTemplate ? templates.find((t) => t.slug === selectedTemplate)?.name : null;
  const draftLabel = selectedTemplateName ?? "a blank waiver";

  const applyToolCall = useCallback((toolName: string, args: Record<string, unknown>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      switch (toolName) {
        case "addSection": {
          const newSection: WaiverSection = {
            id: crypto.randomUUID(),
            heading: args.heading as string,
            body: args.body as string,
            required: (args.required as boolean) ?? true,
          };
          const sections = [...prev.sections];
          const afterId = args.afterSectionId as string | undefined;
          if (afterId) {
            const idx = sections.findIndex((s) => s.id === afterId);
            if (idx >= 0) {
              sections.splice(idx + 1, 0, newSection);
            } else {
              sections.push(newSection);
            }
          } else {
            sections.push(newSection);
          }
          return { ...prev, sections };
        }
        case "updateSection": {
          const sectionId = args.sectionId as string;
          return {
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId
                ? {
                    ...s,
                    heading: (args.heading as string) ?? s.heading,
                    body: (args.body as string) ?? s.body,
                    required: (args.required as boolean) ?? s.required,
                  }
                : s,
            ),
          };
        }
        case "removeSection": {
          return { ...prev, sections: prev.sections.filter((s) => s.id !== args.sectionId) };
        }
        case "setTitle": {
          return { ...prev, title: args.title as string };
        }
        default:
          return prev;
      }
    });
  }, []);

  const [input, setInput] = useState("");

  const {
    messages,
    sendMessage,
    status,
    error: chatError,
  } = useChat({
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
      const args = "args" in toolCall ? (toolCall.args as Record<string, unknown>) : {};
      applyToolCall(toolCall.toolName, args);
    },
    onError: (error) => {
      logError(error, { action: "waiver-chat" });
    },
  });

  const isLoading = status === "streaming" || status === "submitted";
  const canPublish = Boolean(draft?.title.trim() && draft.sections.length > 0);

  function handleSelectTemplate(slug: string) {
    const template = templates.find((t) => t.slug === slug);
    if (!template) return;
    setDraft(template.content);
    setSelectedTemplate(slug);
    setPublishError(null);
  }

  const handlePublish = useCallback(() => {
    if (!draft || !canPublish) return;
    setPublishError(null);
    startPublish(async () => {
      try {
        const result = await actions.publishWaiver({ content: draft });
        if (!result.success) {
          setPublishError(result.error);
          logError(new Error(result.error), { action: "waiver-chat/publish", extra: { code: result.code } });
          return;
        }
        router.push(`/admin/documents/${result.data.id}`);
      } catch (error) {
        setPublishError("Failed to publish waiver. Please try again.");
        logError(error, { action: "waiver-chat/publish", extra: { thrown: true } });
      }
    });
  }, [actions, canPublish, draft, router]);

  // Template selection screen
  if (!draft) {
    return (
      <div className="space-y-4">
        <h2 className="font-semibold text-lg">Choose a starting template</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => (
            <button
              key={t.slug}
              type="button"
              className="card border border-base-300 bg-base-100 text-left transition-shadow hover:shadow-md"
              onClick={() => handleSelectTemplate(t.slug)}
            >
              <div className="card-body gap-2 p-4">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  <h3 className="font-semibold">{t.name}</h3>
                </div>
                <p className="text-base-content/60 text-sm">{t.description}</p>
                <span className="badge badge-ghost badge-sm">{t.category.replaceAll("_", " ")}</span>
              </div>
            </button>
          ))}
        </div>

        <Button
          variant="outline"
          onClick={() =>
            setDraft({
              title: "New Waiver",
              sections: [{ id: "s1", heading: "Section 1", body: "Enter content here...", required: true }],
            })
          }
        >
          <Sparkles className="h-4 w-4" />
          Start from scratch
        </Button>
      </div>
    );
  }

  // Split-pane: chat + preview
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Chat pane */}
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

        {chatError && (
          <div role="alert" className="alert alert-error mx-4 mb-2 text-sm">
            <span>AI error: {chatError.message ?? "Something went wrong. Please try again."}</span>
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
          <Button
            variant="primary"
            type="submit"
            disabled={!input.trim()}
            loading={isLoading}
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>

      {/* Preview pane */}
      <div className="card bg-base-100 shadow">
        <div className="flex flex-col gap-3 border-base-300 border-b p-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-semibold">Preview</h2>
            <p className="text-base-content/60 text-xs">How members will see this waiver</p>
          </div>
          <Button
            variant="primary"
            className="sm:btn-sm"
            disabled={!canPublish || isPublishing}
            onClick={handlePublish}
          >
            {isPublishing ? "Publishing..." : "Publish waiver"}
          </Button>
        </div>
        {publishError && (
          <div role="alert" className="alert alert-error mx-4 mt-4 text-sm">
            <span>{publishError}</span>
          </div>
        )}
        <div className="max-h-[70vh] overflow-y-auto p-6">
          <WaiverRenderer content={draft} />
        </div>
      </div>
    </div>
  );
}
