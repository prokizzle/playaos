"use client";

import { useEffect, useState } from "react";

import NextError from "next/error";

import "./globals.css";

import { ReportProblemButton } from "@/components/report-problem-button";
import { logError } from "@/lib/errors/logger";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [eventId, setEventId] = useState<string>();

  useEffect(() => {
    setEventId(logError(error, { action: "global-error" }));
  }, [error]);

  return (
    <html lang="en">
      <body>
        {/* `NextError` is the default Next.js error page component. Its type
        definition requires a `statusCode` prop. However, since the App Router
        does not expose status codes for errors, we simply pass 0 to render a
        generic error message. */}
        <NextError statusCode={0} />
        <ReportProblemButton eventId={eventId} className="btn btn-outline fixed bottom-6 left-1/2 -translate-x-1/2" />
      </body>
    </html>
  );
}
