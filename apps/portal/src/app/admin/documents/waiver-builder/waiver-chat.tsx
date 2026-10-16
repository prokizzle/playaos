"use client";

import { ChatPane } from "./chat-pane";
import { PreviewPane } from "./preview-pane";
import { TemplatePicker } from "./template-picker";
import { useWaiverChat } from "./use-waiver-chat";
import { useWaiverDraft } from "./use-waiver-draft";
import { draftLabel, selectedTemplateName } from "./waiver-chat-selectors";
import type { WaiverChatProps } from "./waiver-chat-types";

export type { TemplateSummary, WaiverChatActions, WaiverChatProps } from "./waiver-chat-types";

export function WaiverChat({ templates, vars, actions }: WaiverChatProps) {
  const {
    draft,
    selectedTemplate,
    publishError,
    isPublishing,
    canPublish,
    applyToolCall,
    selectTemplate,
    startBlankDraft,
    publish,
  } = useWaiverDraft(templates, actions);

  const { messages, sendMessage, isLoading, error } = useWaiverChat({ draft, applyToolCall });

  if (!draft) {
    return <TemplatePicker templates={templates} onSelectTemplate={selectTemplate} onStartBlank={startBlankDraft} />;
  }

  const label = draftLabel(selectedTemplateName(templates, selectedTemplate));

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ChatPane draftLabel={label} messages={messages} sendMessage={sendMessage} isLoading={isLoading} error={error} />
      <PreviewPane
        draft={draft}
        vars={vars}
        canPublish={canPublish && !isLoading}
        isPublishing={isPublishing}
        publishError={publishError}
        onPublish={publish}
      />
    </div>
  );
}
