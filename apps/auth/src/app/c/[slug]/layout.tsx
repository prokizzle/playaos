import { notFound } from "next/navigation";

import { getBrandingForSlug } from "@/lib/branding";
import { sanitizeBrandingLogoUrl } from "@/lib/branding-logo-url";

export default async function CampLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const branding = await getBrandingForSlug(slug);
  if (!branding) notFound();

  const logoSrc = sanitizeBrandingLogoUrl(branding.logoUrl);

  const cssVars: React.CSSProperties = {
    ["--brand-primary" as string]: branding.primaryColor ?? "#E85D04",
  };

  return (
    <div className="min-h-screen bg-base-100" style={cssVars}>
      <header className="flex items-center p-4">
        {logoSrc ? (
          // biome-ignore lint/performance/noImgElement: per-camp logo; CDN-served, no Image-component optimization needed
          <img src={logoSrc} alt={`${branding.name} logo`} className="h-12" />
        ) : (
          <h1 className="font-semibold text-xl">{branding.name}</h1>
        )}
      </header>
      <main className="px-4 pb-8">{children}</main>
      {branding.showPoweredBy ? (
        <footer className="p-4 text-center text-base-content/60 text-xs">Powered by PlayaOS</footer>
      ) : null}
    </div>
  );
}
