"use client";

import { useEffect } from "react";

import * as Sentry from "@sentry/nextjs";

interface SentryFeedbackWidgetProps {
  user: { id: string; name: string; email: string };
}

/**
 * Mounts the Sentry User Feedback button for signed-in members on desktop, with name and
 * email prefilled from the Sentry user. The integration is registered in
 * instrumentation-client.ts with `autoInject: false`, so nothing renders outside the portal.
 */
export function SentryFeedbackWidget({ user }: SentryFeedbackWidgetProps) {
  useEffect(() => {
    Sentry.setUser({ id: user.id, email: user.email, username: user.name });

    const feedback = Sentry.getFeedback();
    const media = window.matchMedia("(min-width: 768px)");
    let widget: ReturnType<NonNullable<typeof feedback>["createWidget"]> | undefined;
    const updateWidget = () => {
      if (media.matches && feedback && !widget) widget = feedback.createWidget();
      if (!media.matches && widget) {
        widget.removeFromDom();
        widget = undefined;
      }
    };
    updateWidget();
    media.addEventListener("change", updateWidget);

    return () => {
      media.removeEventListener("change", updateWidget);
      widget?.removeFromDom();
      Sentry.setUser(null);
    };
  }, [user.id, user.name, user.email]);

  return null;
}
