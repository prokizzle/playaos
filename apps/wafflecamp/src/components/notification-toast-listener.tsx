"use client";

import { useCallback } from "react";

import { useRouter } from "next/navigation";

import { useRealtimeNotificationToasts } from "@/hooks/use-realtime-notification-toasts";

import { useToast } from "./ui/toast";

interface NotificationToastListenerProps {
  targetRole: "admin" | "member";
}

export function NotificationToastListener({ targetRole }: NotificationToastListenerProps) {
  const { toast } = useToast();
  const router = useRouter();

  const handleNotification = useCallback(
    (payload: { title: string; body: string; category: string; link?: string }) => {
      toast(`${payload.title}: ${payload.body}`, "info");

      if (payload.link) {
        router.prefetch(payload.link);
      }
    },
    [toast, router],
  );

  useRealtimeNotificationToasts({ role: targetRole, onNotification: handleNotification });

  return null;
}
