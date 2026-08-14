"use client";

import { useEffect, useState } from "react";

import Script from "next/script";

import { logError } from "@playa-os/portal-infra/errors/logger";

import { getCheckoutEmail } from "./actions";
import { GivebutterEmailNotice } from "./givebutter-email-notice";

interface GivebutterWidgetProps {
  widgetId: string;
  accountId: string | null;
  className?: string;
}

/** profiles.email for the checkout-email notice. Null (no notice shown) when
 *  signed out, no email on file, or the lookup fails — checkout is never
 *  blocked on this. */
function useCheckoutEmail(): string | null {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCheckoutEmail()
      .then((result) => {
        if (!cancelled) setEmail(result);
      })
      .catch(() => {
        // Signed-out visitors throw here (no org context) — fail silently.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return email;
}

/**
 * Renders a Givebutter donation widget.
 * Uses dangerouslySetInnerHTML because TypeScript doesn't recognize custom elements.
 * This is safe because the widgetId is controlled by the application, not user input.
 *
 * Note: Givebutter widgets auto-adjust height during checkout. The widget's iframe
 * can be styled via CSS to fill available space using [id^="gbnp-"] selector.
 */
export function GivebutterWidget({ widgetId, accountId, className }: GivebutterWidgetProps) {
  const [scriptFailed, setScriptFailed] = useState(false);
  const checkoutEmail = useCheckoutEmail();

  // Sanitize widgetId to only allow alphanumeric characters
  const sanitizedId = (widgetId ?? "").replace(/[^a-zA-Z0-9]/g, "");

  // No valid widget id → render nothing rather than an invalid <givebutter-widget id="">.
  if (!sanitizedId) return null;

  if (!accountId) {
    return <div className="alert alert-warning">Givebutter is not configured for this camp yet.</div>;
  }

  const scriptUrl = new URL("https://widgets.givebutter.com/latest.umd.cjs");
  scriptUrl.searchParams.set("acct", accountId);
  scriptUrl.searchParams.set("p", "other");

  if (scriptFailed) {
    return (
      <div className="alert alert-warning">
        <span>Payment widget failed to load. Try disabling content blockers and refreshing.</span>
      </div>
    );
  }

  return (
    <>
      <Script
        src={scriptUrl.toString()}
        strategy="lazyOnload"
        onError={(e: Error) => {
          logError(e, { action: "givebutter.scriptLoad" });
          setScriptFailed(true);
        }}
      />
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
      <GivebutterEmailNotice email={checkoutEmail} />
      <div
        className={`givebutter-widget-container ${className || ""}`}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: required to render Givebutter web component with pre-validated ID
        dangerouslySetInnerHTML={{
          __html: `<givebutter-widget id="${sanitizedId}"></givebutter-widget>`,
        }}
      />
    </>
  );
}
