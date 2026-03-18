/**
 * Login page — camp-branded Cognito authentication.
 *
 * TODO: Implement Cognito sign-in form with:
 * - Email/password authentication
 * - SSO providers (Google, etc.)
 * - Camp branding (logo, name, theme) from org context
 * - "Forgot password" flow
 * - Redirect to /member or /admin based on role after auth
 */
export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body">
          {/* TODO: Camp logo from org branding */}
          <h1 className="card-title justify-center text-2xl">Sign In</h1>
          <p className="text-center text-base-content/60">Sign in to your camp portal</p>

          {/* TODO: Cognito sign-in form */}
          <div className="mt-6 space-y-4">
            <fieldset className="fieldset">
              {/* biome-ignore lint/a11y/noLabelWithoutControl: input is in the same fieldset, associated implicitly */}
              <label className="fieldset-legend">Email</label>
              <input type="email" placeholder="you@example.com" className="input input-bordered w-full" />
            </fieldset>

            <fieldset className="fieldset">
              {/* biome-ignore lint/a11y/noLabelWithoutControl: input is in the same fieldset, associated implicitly */}
              <label className="fieldset-legend">Password</label>
              <input type="password" placeholder="********" className="input input-bordered w-full" />
            </fieldset>

            <button type="button" className="btn btn-primary w-full">
              Sign In
            </button>
          </div>

          <div className="divider">OR</div>

          {/* TODO: SSO providers */}
          <button type="button" className="btn btn-outline w-full">
            Continue with Google
          </button>
        </div>
      </div>
    </div>
  );
}
