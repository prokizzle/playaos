import { Suspense } from "react";

import { getLogoProps } from "@/lib/sanity/site-settings";
import { getVerifyStory, resolveVerifyContent } from "@/lib/sanity/verify";

import VerifyForm from "./verify-form";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const isDraft = params.draft === "true";
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [verifyStory, logo] = await Promise.all([getVerifyStory(version), getLogoProps()]);
  const heroBlok = verifyStory?.content.sections?.find((s) => s.component === "verify_hero") ?? null;
  const content = resolveVerifyContent(heroBlok);

  return (
    <Suspense>
      <VerifyForm content={content} logoSrc={logo.src} />
    </Suspense>
  );
}
