import { Bricolage_Grotesque } from "next/font/google";
import { headers } from "next/headers";
import Link from "next/link";

import { Compass, Home, Search, User, Users } from "lucide-react";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { MarketingNotFound } from "@/components/marketing/marketing-not-found";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { isMarketingHost } from "@/lib/marketing/host";

import "./(marketing)/marketing.css";

// Mirror the marketing layout so the dusk theme + display face resolve on the
// marketing-host 404, which is rendered by the root layout (not the marketing one).
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-bricolage",
});

export default async function NotFound() {
  const host = (await headers()).get("host") ?? "";

  if (isMarketingHost(host)) {
    const appUrl = getMarketingAppUrl();

    return (
      <div className={`${bricolage.variable} playa flex min-h-screen flex-col`}>
        <MarketingHeader appUrl={appUrl} />
        <main className="flex-1">
          <MarketingNotFound />
        </main>
        <MarketingFooter appUrl={appUrl} />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-base-200 p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="rounded-full bg-primary/10 p-6 text-primary">
              <Compass className="h-16 w-16 animate-pulse" />
            </div>
          </div>
          <h1 className="font-bold text-5xl">404</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">Lost in the Dust?</h2>
          <p className="text-base-content/60">
            We couldn&apos;t find the page you&apos;re looking for. Maybe it was blown away by a dust storm or moved to
            a new camp.
          </p>
        </div>

        <div className="rounded-box bg-base-100 p-2 shadow-xl">
          <form action="/member/directory" method="GET" className="relative">
            <input
              name="q"
              type="text"
              placeholder="Search campers..."
              className="input input-ghost w-full pr-12 focus:bg-transparent"
            />
            <button type="submit" className="btn btn-primary btn-sm absolute top-1 right-1 h-9 w-9 p-0">
              <Search className="h-4 w-4" />
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link href="/member/dashboard" className="btn btn-outline gap-2">
            <Home className="h-4 w-4" />
            Dashboard
          </Link>
          <Link href="/member/directory" className="btn btn-outline gap-2">
            <Users className="h-4 w-4" />
            Directory
          </Link>
          <Link href="/member/profile" className="btn btn-outline gap-2">
            <User className="h-4 w-4" />
            Profile
          </Link>
          <Link href="/" className="btn btn-ghost gap-2">
            Home
          </Link>
        </div>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;The Playa provides... just not this page.&rdquo;
        </div>
      </div>
    </div>
  );
}
