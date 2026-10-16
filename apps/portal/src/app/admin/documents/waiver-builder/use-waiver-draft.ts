"use client";

import { useCallback, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { applyToolCallToDraft } from "./waiver-chat-reducer";
import { canPublishDraft } from "./waiver-chat-selectors";
import type { TemplateSummary, WaiverChatActions, WaiverToolArgs } from "./waiver-chat-types";

/** Owns the waiver draft, template selection, and the publish lifecycle. */
export function useWaiverDraft(templates: TemplateSummary[], actions: WaiverChatActions) {
  const router = useRouter();
  const [draft, setDraft] = useState<WaiverContent | null>(null);
  const draftRef = useRef(draft);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [isPublishing, startPublish] = useTransition();

  const applyToolCall = useCallback((toolName: string, args: WaiverToolArgs) => {
    const next = applyToolCallToDraft(draftRef.current, toolName, args);
    if (!next) throw new Error("Select a waiver draft before editing");
    draftRef.current = next;
    setDraft(next);
    return next;
  }, []);

  const selectTemplate = useCallback(
    (slug: string) => {
      const template = templates.find((t) => t.slug === slug);
      if (!template) return;
      draftRef.current = template.content;
      setDraft(template.content);
      setSelectedTemplate(slug);
      setPublishError(null);
    },
    [templates],
  );

  const startBlankDraft = useCallback((blank: WaiverContent) => {
    draftRef.current = blank;
    setDraft(blank);
  }, []);

  const canPublish = canPublishDraft(draft);

  const publish = useCallback(() => {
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

  return {
    draft,
    selectedTemplate,
    publishError,
    isPublishing,
    canPublish,
    applyToolCall,
    selectTemplate,
    startBlankDraft,
    publish,
  };
}
