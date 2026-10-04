"use client";

import { useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import { useToast } from "@playa-os/portal-ui/ui/toast";

import { useRealtimeNotifications } from "@/hooks/use-realtime-notifications";

/**
 * Toasts notifications addressed to the current member.
 *
 * Recipient scoping is enforced SERVER-SIDE by the notification_log RLS policy
 * (PLA-978): a session only receives rows whose `user_ids` contains that member's
 * profile. A client-side filter would be theatre — the row would still be delivered to
 * the browser before being discarded.
 *
 * The old `targetRole` prop is gone: it was accepted, never read, and had exactly one
 * caller passing one value, so it distinguished nothing. Role is not the right axis
 * anyway — recipiency is.
 */
interface NotificationToastListenerProps {
  /**
   * The camp currently being viewed. RLS cannot express this: a session token carries no
   * org claim (tenancy comes from the host, ADR-024), so a multi-camp member legitimately
   * matches their own notifications in EVERY camp they belong to. Without this filter,
   * camp A's portal would toast a camp B notification.
   */
  orgId: string;
}

const EMPTY_NOTIFICATIONS: never[] = [];

export function NotificationToastListener({ orgId }: NotificationToastListenerProps) {
  const { toast } = useToast();
  const router = useRouter();
  const seenIds = useRef(new Set<string>());
  const initialized = useRef(false);

  const notifications = useRealtimeNotifications({ initialData: EMPTY_NOTIFICATIONS, orgId });

  useEffect(() => {
    // On first load, just record existing IDs without toasting
    if (!initialized.current) {
      for (const n of notifications) {
        if (n.id) seenIds.current.add(n.id);
      }
      initialized.current = true;
      return;
    }

    for (const n of notifications) {
      if (!n.id || seenIds.current.has(n.id)) continue;
      seenIds.current.add(n.id);

      const title = (n.title as string | undefined) ?? "";
      const body = (n.body as string | undefined) ?? "";
      toast(`${title}: ${body}`, "info");

      const data = n.data as Record<string, unknown> | undefined;
      const link = data?.link as string | undefined;
      if (link) {
        router.prefetch(link);
      }
    }
  }, [notifications, toast, router]);

  return null;
}
