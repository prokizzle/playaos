import { notFound } from "next/navigation";

import { getBrandingForSlug } from "@/lib/branding";

import { CampSignUpForm } from "./sign-up-form";

interface SignUpSearchParams {
  return_to?: string;
  state?: string;
  code_challenge?: string;
  mode?: string;
  client_id?: string;
}

export default async function CampSignUpPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SignUpSearchParams>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const branding = await getBrandingForSlug(slug);
  if (!branding) notFound();
  return (
    <CampSignUpForm
      slug={slug}
      brandingName={branding.name}
      returnTo={sp.return_to}
      state={sp.state}
      codeChallenge={sp.code_challenge}
      mode={sp.mode === "exchange" ? "exchange" : "session"}
      clientId={sp.client_id}
    />
  );
}
