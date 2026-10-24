"use client";

import type { MemberPreferences as Preferences } from "@playaos/api-client";
import { MemberPreferences } from "@playaos/ui-kit";

import { saveMemberPreferences } from "../../profile/preferences-actions";
import { reloadMemberPreferences, unwrapPreferencesResult } from "../../profile/preferences-client";

export function PreferencesPanel({ preferences, subjectKey }: { preferences: Preferences; subjectKey?: string }) {
  return (
    <MemberPreferences
      preferences={preferences}
      subjectKey={subjectKey}
      loadPreferences={reloadMemberPreferences}
      onSave={async (patch) => {
        unwrapPreferencesResult(await saveMemberPreferences(patch));
      }}
    />
  );
}
