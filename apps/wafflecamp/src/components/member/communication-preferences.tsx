"use client";

import { MemberPreferences } from "@playaos/ui-kit";

import { reloadMemberPreferences } from "@/app/(portal)/member/profile/preferences-client";
import type { Result } from "@/lib/errors/result";

export interface CommunicationPreferencesProps {
  subjectKey?: string;
  emailMarketingOptIn: boolean;
  onToggle: (optIn: boolean) => Promise<Result<void>>;
}
export function CommunicationPreferences({ emailMarketingOptIn, onToggle, subjectKey }: CommunicationPreferencesProps) {
  return (
    <MemberPreferences
      subjectKey={subjectKey}
      preferences={{ emailMarketingOptIn }}
      modules={{ adminNotifications: false }}
      loadPreferences={reloadMemberPreferences}
      onSave={async (patch) => {
        if (patch.emailMarketingOptIn === undefined) return;
        const result = await onToggle(patch.emailMarketingOptIn);
        if (!result.success) throw new Error(result.error);
      }}
    />
  );
}
