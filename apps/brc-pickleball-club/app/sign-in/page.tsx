import { safeNext } from "@/lib/playaos/redirect-safe";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ return_to?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.return_to);
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16 text-court">
      <div className="w-full max-w-md rounded-2xl border border-court/10 bg-white p-8 shadow-xl shadow-court/10 sm:p-10">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">BRC sign-in</h1>
          <p className="text-sm text-court/70">Use your camp account to reach the BRC portal.</p>
          {params.error && (
            <p role="alert" className="text-sm text-red-600">
              We couldn&apos;t complete sign-in. Please try again.
            </p>
          )}
        </div>
        <div className="mt-8 flex flex-col gap-3">
          <a
            href={`/auth/start?return_to=${encodeURIComponent(next)}`}
            className="inline-flex w-full items-center justify-center rounded-md bg-court px-5 py-2.5 text-sm font-medium text-cream transition hover:bg-court/90 focus:outline-none focus:ring-2 focus:ring-court/40 focus:ring-offset-2"
          >
            Sign in with PlayaOS
          </a>
          <p className="text-center text-xs text-court/50">You&apos;ll return here after signing in.</p>
        </div>
      </div>
    </main>
  );
}
