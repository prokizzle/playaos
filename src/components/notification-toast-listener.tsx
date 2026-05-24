"use client";

import { useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import { useRealtimeNotifications } from "@playa-os/portal-infra/realtime/use-realtime-notifications";

import { useToast } from "./ui/toast";

interface NotificationToastListenerProps {
  targetRole: "admin" | "member";
}

export function NotificationToastListener({ targetRole: _targetRole }: NotificationToastListenerProps) {
  const { toast } = useToast();
  const router = useRouter();
  const seenIds = useRef(new Set<string>());
  const initialized = useRef(false);

  const notifications = useRealtimeNotifications({ initialData: [] });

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
