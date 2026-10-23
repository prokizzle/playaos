"use client";

import { type JSX, useEffect, useState } from "react";

import type { PlayaosBackend } from "@/lib/playaos/flag";
import { PlayaosDeferredError } from "@/lib/playaos/legacy-only";
import { createClient } from "@/lib/supabase/client";

import { PaymentEmailNotice } from "./payment-email-notice";

interface GivebutterWidgetProps {
  widgetId: string;
  className?: string;
  /**
   * Server-resolved `globalBackend()`. The flag is server-only env, so a client
   * component cannot read it itself. Under `playaos` the widget is a deferred
   * row: it throws instead of reading the legacy `profiles` table. Required so a
   * caller that forgets to thread it fails typecheck instead of meaning legacy.
   */
  backend: PlayaosBackend;
}

/**
 * The address incoming payments are matched on, or null when signed out.
 *
 * Resolved here rather than passed in: the widget is the one chokepoint every
 * payment surface goes through, so every caller gets the notice without having
 * to remember to thread a prop. Prefers profiles.email because that is the
 * column the Givebutter webhook matches against.
 */
function usePaymentAccountEmail(): string | null {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) return;

        const { data: profile, error } = await supabase
          .from("profiles")
          .select("email")
          .eq("id", user.id)
          .maybeSingle();
        if (!active) return;

        // maybeSingle() reports failures in `error` rather than throwing, so this
        // has to be checked explicitly. Falling back to the auth email on a failed
        // lookup would risk naming an address the webhook won't match on — worse
        // than showing nothing, since the whole point is to prevent a mismatch.
        if (error) return;

        setEmail(profile?.email ?? user.email ?? null);
      } catch {
        // Never block checkout on this — the notice is guidance, not a gate.
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, []);

  return email;
}

const sanitizeGivebutterWidgetId = (widgetId: string): string => {
  // Givebutter widget IDs are expected to be alphanumeric.
  return widgetId.replace(/[^a-zA-Z0-9]/g, "");
};

const renderGivebutterWidgetElementHtml = (widgetId: string): string | null => {
  const sanitizedId = sanitizeGivebutterWidgetId(widgetId);

  if (!sanitizedId) {
    return null;
  }

  return `<givebutter-widget id="${sanitizedId}"></givebutter-widget>`;
};

/**
 * Renders a Givebutter donation widget.
 * Uses dangerouslySetInnerHTML because TypeScript doesn't recognize custom elements.
 * The widgetId is rendered through renderGivebutterWidgetElementHtml(), which
 * strips characters that could escape the id attribute.
 *
 * Note: Givebutter widgets auto-adjust height during checkout. The widget's iframe
 * can be styled via CSS to fill available space using [id^="gbnp-"] selector.
 */
export function GivebutterWidget({ widgetId, className, backend }: GivebutterWidgetProps): JSX.Element | null {
  const accountEmail = usePaymentAccountEmail();
  // Throwing during render means the effect above never commits, so the legacy
  // profile lookup does not run.
  if (backend === "playaos") {
    throw new PlayaosDeferredError("Givebutter widget");
  }
  const widgetHtml = renderGivebutterWidgetElementHtml(widgetId);

  if (!widgetHtml) {
    return null;
  }

  return (
    <>
      <PaymentEmailNotice email={accountEmail} />
      <style>
        {`
          .givebutter-widget-container {
            min-height: 600px;
          }
          .givebutter-widget-container givebutter-widget {
            display: block;
            width: 100%;
            min-height: 600px;
          }
          /* Target the Givebutter iframe */
          .givebutter-widget-container iframe[id^="gbnp-"] {
            min-height: 600px !important;
            height: 100% !important;
          }
        `}
      </style>
      <div
        className={`givebutter-widget-container ${className || ""}`}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: required to render Givebutter web component; widgetId is sanitized by renderGivebutterWidgetElementHtml
        dangerouslySetInnerHTML={{
          __html: widgetHtml,
        }}
      />
    </>
  );
}
