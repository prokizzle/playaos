import { redirect } from "next/navigation";

import { SignOutButton } from "@/components/sign-out-button";
import { getSignedInAuthRedirect } from "@/lib/auth/fast-path";
import { authAppUrl } from "@/lib/auth/flags";
import { getPlatformUser } from "@/lib/auth/platform";
import { getRequestOrg } from "@/lib/org-context.server";

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const sp = await searchParams;
  if (sp.error === "account_deactivated" || (Array.isArray(sp.error) && sp.error.includes("account_deactivated"))) {
    return <DeactivatedAccountMessage />;
  }

  // Signed-in fast path — avoids a wasted roundtrip through auth.playaos.app.
  const [user, org] = await Promise.all([getPlatformUser(), getRequestOrg()]);
  const signedInRedirect = await getSignedInAuthRedirect(user, org);
  if (signedInRedirect) redirect(signedInRedirect);

  // Portal: camp-scoped login on auth.playaos.app. Platform host: the neutral
  // surface (a static info card today; future Phase will build the neutral
  // login form there). Session-mode handoff uses a path-only return_to;
  // cross-host return is implemented in apps/auth's complete page.
  const returnTo = "/";
  const target = org ? `${authAppUrl}/c/${org.slug}/login` : `${authAppUrl}/login`;
  redirect(`${target}?return_to=${encodeURIComponent(returnTo)}`);
}

function DeactivatedAccountMessage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-base-200 px-4 py-12">
      <section className="w-full max-w-md rounded-lg bg-base-100 p-8 shadow-sm">
        <h1 className="font-semibold text-2xl text-base-content">Account deactivated</h1>
        <p className="mt-3 text-base-content/70">
          Your account has been deactivated. Contact your camp administrator if you think this is a mistake.
        </p>
        <div className="mt-6">
          <SignOutButton redirectTo="/login" variant="primary" className="w-full" />
        </div>
      </section>
    </main>
  );
}
