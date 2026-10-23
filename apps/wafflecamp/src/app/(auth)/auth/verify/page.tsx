import { Suspense } from "react";

import { getVerifyStory, resolveVerifyContent } from "@/lib/storyblok/verify";

import VerifyForm from "./verify-form";

export default async function VerifyPage() {
  const verifyStory = await getVerifyStory("published");
  const heroBlok = verifyStory?.content.sections?.find((s) => s.component === "verify_hero") ?? null;
  const content = resolveVerifyContent(heroBlok);

  return (
    <Suspense>
      <VerifyForm content={content} />
    </Suspense>
  );
}
