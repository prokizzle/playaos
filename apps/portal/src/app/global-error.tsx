"use client";

import { useEffect, useState } from "react";

import "./globals.css";

import NextError from "next/error";

import * as Sentry from "@sentry/nextjs";

import { filterClientSentryEvent } from "../lib/sentry-client-before-send";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [eventId, setEventId] = useState<string>();

  useEffect(() => {
    setEventId(undefined);
    const client = Sentry.getClient();
    if (!client?.getDsn() || client.getOptions().enabled === false) return;
    const event = { exception: { values: [{ type: error.name, value: error.message }] } };
    if (!filterClientSentryEvent(event, { originalException: error, syntheticException: error })) return;
    setEventId(Sentry.captureException(error));
  }, [error]);

  return (
    <html lang="en">
      <body>
        {/* App Router does not expose a status code here, so 0 renders the generic error page. */}
        <NextError statusCode={0} />
        {eventId && (
          // Sentry crash-report dialog: attaches the member's description to this error event.
          <button
            type="button"
            className="btn btn-outline fixed bottom-6 left-1/2 -translate-x-1/2"
            onClick={() => Sentry.showReportDialog({ eventId })}
          >
            Report this problem
          </button>
        )}
      </body>
    </html>
  );
}
