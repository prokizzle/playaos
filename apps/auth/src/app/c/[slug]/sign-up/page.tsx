import { notFound } from "next/navigation";

import { getBrandingForSlug } from "@/lib/branding";

import { CampSignUpForm } from "./sign-up-form";

export default async function CampSignUpPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const branding = await getBrandingForSlug(slug);
  if (!branding) notFound();
  return <CampSignUpForm slug={slug} brandingName={branding.name} />;
}
