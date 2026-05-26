// src/app/(public)/unsubscribed/page.tsx
import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { AlertTriangle, MailX } from "lucide-react";

interface UnsubscribedPageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function UnsubscribedPage({ searchParams }: UnsubscribedPageProps) {
  const params = await searchParams;
  const isSuccess = params.success === "true";
  const error = params.error;

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body text-center">
          {isSuccess ? (
            <>
              <MailX className="mx-auto h-12 w-12 text-base-content/40" />
              <h1 className="card-title justify-center text-2xl">Unsubscribed</h1>
              <p className="text-base-content/70">
                You&apos;ve been unsubscribed from marketing emails. You&apos;ll still receive important account
                updates.
              </p>
            </>
          ) : (
            <>
              <AlertTriangle className="mx-auto h-12 w-12 text-warning" />
              <h1 className="card-title justify-center text-2xl">Something went wrong</h1>
              <p className="text-base-content/70">
                {error === "missing_token" && "The unsubscribe link is invalid."}
                {error === "invalid_token" && "This link has expired or is invalid."}
                {error === "update_failed" && "We couldn't update your preferences. Please try again."}
                {!error && "An unknown error occurred."}
              </p>
            </>
          )}

          <div className="card-actions mt-4 justify-center">
            <Button asChild variant="primary">
              <Link href="/">Go to Homepage</Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
