// TODO: Implement Cognito login form using @playa-os/auth
// This replaces the Clerk-based login at src/app/(auth)/login/
// See: packages/auth/ for Cognito session utilities

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <div className="card w-full max-w-md bg-base-100 shadow-lg">
        <div className="card-body">
          <h1 className="card-title justify-center text-2xl">Sign in to Playa OS</h1>
          <p className="text-center text-base-content/60 text-sm">Organization management console</p>

          {/* TODO: Email/password form using Cognito */}
          <form className="mt-6 space-y-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                placeholder="you@example.com"
                className="input input-bordered w-full"
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                placeholder="********"
                className="input input-bordered w-full"
                required
              />
            </fieldset>

            <button type="submit" className="btn btn-primary w-full">
              Sign In
            </button>
          </form>

          {/* TODO: SSO buttons (Google, etc.) via Cognito Identity Providers */}
          <div className="divider">or</div>
          <button type="button" className="btn btn-outline w-full" disabled>
            Continue with Google (TODO)
          </button>
        </div>
      </div>
    </div>
  );
}
