import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import type { Result } from "@playa-os/portal-infra/errors/result";

export interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  category: string;
  content: WaiverContent;
}

export interface WaiverChatActions {
  publishWaiver: (input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>;
}

export interface WaiverChatProps {
  templates: TemplateSummary[];
  vars: WaiverVars;
  actions: WaiverChatActions;
}

/** Shape of the tool-call arguments the AI assistant sends to mutate the draft. */
export type WaiverToolArgs = Record<string, unknown>;
