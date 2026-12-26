import { Card } from "@playaos/ui-kit";
import type { Metadata } from "next";

import { ConfigureNotice } from "@/components/configure-notice";
import { readAuthConfig, readSiteConfig } from "@/lib/config";
import { safeReturnTo } from "@/lib/redirect-safe";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  "not-configured": "Member sign-in is not configured on this site yet.",
  "auth-failed": "Sign-in did not complete. Please try again.",
  denied: "Sign-in was cancelled.",
};

type Params = Promise<{ return_to?: string | string[]; error?: string | string[] }>;

export default async function SignInPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const auth = readAuthConfig();
  const site = readSiteConfig();
  const returnTo = safeReturnTo(typeof params.return_to === "string" ? params.return_to : null);
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;

  if (!auth.ok) return <ConfigureNotice feature="Member sign-in" missing={auth.missing} />;
  return (
    <div className="mx-auto max-w-md pt-8">
      <Card title={`${site.campName} members`} subtitle="Sign in with your PlayaOS account." bodyClassName="space-y-4">
        {error ? (
          <div role="alert" className="alert alert-warning text-sm">
            {error}
          </div>
        ) : null}
        <a href={`/auth/start?return_to=${encodeURIComponent(returnTo)}`} className="btn btn-primary w-full">
          Continue to sign in
        </a>
        <p className="text-sm opacity-70">Not a member yet? Applications open on the apply page.</p>
      </Card>
    </div>
  );
}
