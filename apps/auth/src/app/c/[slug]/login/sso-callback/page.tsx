import { AuthenticateWithRedirectCallback } from "@clerk/nextjs";

// SSO callback for /c/[slug]/login. Clerk's component finishes the
// OAuth round-trip and navigates to the `redirectUrl` set on the
// useSignIn flow (in our case, /c/[slug]/login/complete). The login-form
// has already persisted `mode`/`return_to`/etc. to sessionStorage; the
// /complete page consumes them.
export default function SSOCallbackPage() {
  return <AuthenticateWithRedirectCallback />;
}
