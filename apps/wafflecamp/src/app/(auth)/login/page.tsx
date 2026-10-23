import { Suspense } from "react";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";
import { resolveAuthDestination } from "@/lib/auth/resolve-destination";
import {
  getValidLoginRedirectFromQuery,
  getValidRedirectUrl,
  REDIRECT_QUERY_PARAM,
} from "@/lib/contracts/login-redirect";
import { getOgImageUrl, getSharePreviewForPath } from "@/lib/og/share-preview";
import { globalBackend } from "@/lib/playaos/flag";
import { getLoginStory, resolveLoginContent } from "@/lib/storyblok/login";
import { createClient } from "@/lib/supabase/server";

import { LoginPageContent } from "./login-page-content";
import { PlayaosLoginContent } from "./playaos-login-content";

type LoginSearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Descriptive OG unfurls for shared portal links. Unfurl bots have no auth cookies, so
 * the middleware redirects /admin/* to /login?redirect=<path> — the bot reads its OG
 * tags here. Serve metadata describing the shared page (static text only; no data).
 */
export async function generateMetadata({ searchParams }: { searchParams: LoginSearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const raw = params[REDIRECT_QUERY_PARAM];
  const redirectParam = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;
  const preview = getSharePreviewForPath(redirectParam);
  if (!preview) return {};

  const ogTitle = `${preview.title} | ${APP_CONFIG.name} Admin`;
  // /api/og serves only mapped routes (generic fallback 404s), so generic previews get
  // the site logo. Keyed by matched route, not raw path, so the image set stays finite.
  const ogImage = preview.generic
    ? { url: "/wafflecamp.webp", width: 512, height: 512, alt: `${APP_CONFIG.name} logo` }
    : { url: getOgImageUrl(preview.route), width: 1200, height: 630, alt: ogTitle };
  return {
    title: preview.title,
    description: preview.description,
    openGraph: {
      title: ogTitle,
      description: preview.description,
      url: `${APP_CONFIG.url}${preview.path}`,
      siteName: APP_CONFIG.name,
      locale: "en_US",
      type: "website",
      images: [ogImage],
    },
    twitter: {
      card: preview.generic ? "summary" : "summary_large_image",
      title: ogTitle,
      description: preview.description,
      images: [ogImage.url],
    },
    // Login-with-redirect URLs are share targets, not search results.
    robots: { index: false, follow: false },
  };
}

async function loadLoginContent() {
  const loginStory = await getLoginStory("published");
  const heroBlok = loginStory?.content.sections?.find((s) => s.component === "login_hero") ?? null;
  return resolveLoginContent(heroBlok);
}

function LoginFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <span className="loading loading-spinner loading-lg" />
    </div>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  // PLAYAOS_BACKEND=playaos: sign-in is the PlayaOS OAuth hand-off (ADR-102),
  // so the legacy session check and forms below are never reached.
  if (globalBackend() === "playaos") {
    const content = await loadLoginContent();
    return (
      <Suspense fallback={<LoginFallback />}>
        <PlayaosLoginContent brandTitle={content.brand_title} />
      </Suspense>
    );
  }

  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const raw = params[REDIRECT_QUERY_PARAM];
    const redirectParam = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : undefined;
    const fromQuery = getValidLoginRedirectFromQuery(redirectParam);
    if (fromQuery) {
      redirect(fromQuery);
    }

    const cookieHeader = (await headers()).get("cookie");
    const fromCookie = getValidRedirectUrl(cookieHeader);
    if (fromCookie) {
      redirect(fromCookie);
    }

    const { data: profile } = await supabase.from("profiles").select("role, status").eq("id", user.id).maybeSingle();
    redirect(await resolveAuthDestination(supabase, { userId: user.id, profile }));
  }

  const content = await loadLoginContent();

  return (
    <Suspense fallback={<LoginFallback />}>
      <LoginPageContent content={content} />
    </Suspense>
  );
}
