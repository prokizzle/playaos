import { notFound } from "next/navigation";

import { getBrandingForSlug } from "@/lib/branding";

import { CampLoginForm } from "./login-form";

interface LoginSearchParams {
  return_to?: string;
  state?: string;
  code_challenge?: string;
  mode?: string;
  client_id?: string;
}

export default async function CampLoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<LoginSearchParams>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  // Re-fetch branding for legal copy + display name even when layout resolves first.
  const branding = await getBrandingForSlug(slug);
  if (!branding) notFound();

  return (
    <CampLoginForm
      slug={slug}
      brandingName={branding.name}
      legalCopy={branding.legalCopy}
      returnTo={sp.return_to}
      state={sp.state}
      codeChallenge={sp.code_challenge}
      mode={sp.mode === "exchange" ? "exchange" : "session"}
      clientId={sp.client_id}
    />
  );
}
