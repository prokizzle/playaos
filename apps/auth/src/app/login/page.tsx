// Neutral surface at /login (no slug). Reached by platform-admin
// flows (PLA-573) and by users who landed here without a camp slug.
// Renders a brief PlayaOS sign-in card pointing back to platform.
export default function NeutralLoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body text-center">
          <h1 className="font-bold text-2xl">Sign in to PlayaOS</h1>
          <p className="mt-2 text-base-content/70 text-sm">
            This is the central PlayaOS sign-in page. To sign in to a specific camp, visit your camp&apos;s subdomain
            and click &ldquo;Sign in&rdquo; from there.
          </p>
          <a href="https://playaos.app" className="btn btn-primary btn-block mt-6">
            Go to playaos.app
          </a>
        </div>
      </div>
    </main>
  );
}
