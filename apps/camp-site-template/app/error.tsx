"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="space-y-4 pt-10 text-center">
      <h1 className="text-3xl font-semibold">Something went wrong</h1>
      <p className="opacity-75">The page could not load. Please try again.</p>
      <button type="button" className="btn btn-primary" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
