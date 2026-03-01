import { Suspense } from "react";

import { getLoginStory, resolveLoginContent } from "@/lib/sanity/login";
import { getLogoProps } from "@/lib/sanity/site-settings";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { LoginPageContent } from "./login-page-content";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = params.draft === "true";
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [loginStory, authSignIn, logo] = await Promise.all([
    getLoginStory(version),
    getAuthSignInSettings(),
    getLogoProps(),
  ]);
  const heroBlok = loginStory?.content.sections?.find((s) => s.component === "login_hero") ?? null;
  const content = resolveLoginContent(heroBlok);

  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <span className="loading loading-spinner loading-lg" />
        </div>
      }
    >
      <LoginPageContent content={content} authSignIn={authSignIn} logoSrc={logo.src} />
    </Suspense>
  );
}
