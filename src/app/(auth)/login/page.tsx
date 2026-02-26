import { Suspense } from "react";

import { getLoginStory, resolveLoginContent } from "@/lib/storyblok/login";

import { LoginPageContent } from "./login-page-content";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = "_storyblok" in params || params.draft === "true";
  const storyblokVersion = isDraft ? ("draft" as const) : ("published" as const);

  const loginStory = await getLoginStory(storyblokVersion);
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
      <LoginPageContent content={content} />
    </Suspense>
  );
}
