// src/app/(public)/unsubscribed/page.tsx
import Link from "next/link";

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
              <div className="text-5xl">📭</div>
              <h1 className="text-center font-bold text-2xl tracking-tight">Unsubscribed</h1>
              <p className="text-base-content/70">
                You&apos;ve been unsubscribed from marketing emails. You&apos;ll still receive important account
                updates.
              </p>
            </>
          ) : (
            <>
              <div className="text-5xl">⚠️</div>
              <h1 className="text-center font-bold text-2xl tracking-tight">Something went wrong</h1>
              <p className="text-base-content/70">
                {error === "missing_token" && "The unsubscribe link is invalid."}
                {error === "invalid_token" && "This link has expired or is invalid."}
                {error === "update_failed" && "We couldn't update your preferences. Please try again."}
                {error === "moved" &&
                  "Online unsubscribe is temporarily unavailable while we move to a new system. Email info@wafflecamp.com and we'll remove you from marketing emails."}
                {!error && "An unknown error occurred."}
              </p>
            </>
          )}

          <div className="card-actions mt-4 justify-center">
            <Link href="/" className="btn btn-primary">
              Go to Homepage
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
