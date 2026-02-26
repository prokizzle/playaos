import { Suspense } from "react";

import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";
import { getLoginStory, resolveLoginContent } from "@/lib/sanity/login";

import { LoginPageContent } from "./login-page-content";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = params.draft === "true";
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [loginStory, authSignIn] = await Promise.all([
    getLoginStory(version),
    getAuthSignInSettings(),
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
      <LoginPageContent content={content} authSignIn={authSignIn} />
    </Suspense>
  );
}
