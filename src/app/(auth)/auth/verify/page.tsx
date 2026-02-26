import { Suspense } from "react";

import { getVerifyStory, resolveVerifyContent } from "@/lib/storyblok/verify";

import VerifyForm from "./verify-form";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = "_storyblok" in params || params.draft === "true";
  const storyblokVersion = isDraft ? ("draft" as const) : ("published" as const);

  const verifyStory = await getVerifyStory(storyblokVersion);
  const heroBlok = verifyStory?.content.sections?.find((s) => s.component === "verify_hero") ?? null;
  const content = resolveVerifyContent(heroBlok);

  return (
    <Suspense>
      <VerifyForm content={content} />
    </Suspense>
  );
}
