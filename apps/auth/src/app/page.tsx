/**
 * Neutral landing for auth.playaos.app root.
 * Per-camp login lives at /c/{slug}/login (lands in PLA-490d).
 */
export default function NeutralAuthPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="font-semibold text-2xl text-base-content">PlayaOS</h1>
        <p className="mt-2 text-base-content/70">Sign in via your camp&apos;s subdomain.</p>
      </div>
    </main>
  );
}
