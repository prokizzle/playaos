"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { MemberPreferences } from "@playaos/ui-kit";

import { reloadMemberPreferences } from "@/app/(portal)/member/profile/preferences-client";
import type { Result } from "@/lib/errors/result";
import type { AdminNotificationPrefs } from "@/lib/notifications/admin-notification-prefs";

export interface AdminNotificationPreferencesProps {
  subjectKey?: string;
  prefs: AdminNotificationPrefs;
  onUpdate: (prefs: AdminNotificationPrefs) => Promise<Result<void>>;
}
export function AdminNotificationPreferences({ prefs, onUpdate, subjectKey }: AdminNotificationPreferencesProps) {
  const latest = useRef({ prefs, subjectKey });
  const generation = useRef(0);
  useLayoutEffect(() => {
    generation.current++;
    latest.current = { prefs, subjectKey };
  }, [prefs, subjectKey]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  return (
    <MemberPreferences
      subjectKey={subjectKey}
      preferences={{ emailMarketingOptIn: false, adminNotifications: prefs }}
      modules={{ communication: false }}
      loadPreferences={async () => {
        const request = ++generation.current;
        const next = await reloadMemberPreferences();
        if (request === generation.current && latest.current.subjectKey === subjectKey && next.adminNotifications)
          latest.current = { prefs: next.adminNotifications, subjectKey };
        return next;
      }}
      onSave={async (patch) => {
        if (!patch.adminNotifications) return;
        generation.current++;
        const result = await onUpdate({ ...latest.current.prefs, ...patch.adminNotifications });
        if (!result.success) throw new Error(result.error);
      }}
    />
  );
}
