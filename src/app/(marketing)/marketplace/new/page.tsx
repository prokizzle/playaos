"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { PostListingForm } from "@/components/marketing/marketplace/post-listing-form";
import { getMarketplaceClient, marketplaceSignInUrl, uploadListingImages } from "@/lib/marketplace/client";
import { createMarketplaceSupabaseClient } from "@/lib/marketplace/supabase-browser";

type AuthState = { status: "loading" } | { status: "signed-out" } | { status: "signed-in"; email?: string };
type MarketplaceSupabase = ReturnType<typeof createMarketplaceSupabaseClient>;

export default function NewListingPage() {
  const router = useRouter();
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  // Create the browser Supabase client only on the client (a ref, not render
  // state) — instantiating it during SSR/prerender would run before the
  // NEXT_PUBLIC_* env is available and break the static build.
  const supabaseRef = useRef<MarketplaceSupabase | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const supabase = createMarketplaceSupabaseClient();
      supabaseRef.current = supabase;
      void supabase.auth.getSession().then(({ data, error }) => {
        if (cancelled) return;
        setAuth(
          error || !data.session
            ? { status: "signed-out" }
            : { status: "signed-in", email: data.session.user.email ?? undefined },
        );
      });
    } catch {
      // Misconfigured env (no Supabase) — degrade to signed-out rather than crash.
      if (!cancelled) setAuth({ status: "signed-out" });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <section className="playa-band-night px-4 py-12 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-2xl">
          <Link
            href="/marketplace"
            className="text-[var(--playa-alkali)]/70 text-sm transition hover:text-[var(--playa-alkali)]"
          >
            ← Back to marketplace
          </Link>
          <h1 className="playa-display mt-4 font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
            Post a listing
          </h1>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-12 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-2xl">
          {auth.status === "loading" ? (
            <p className="text-[var(--playa-night)]/60">Loading…</p>
          ) : auth.status === "signed-out" ? (
            <div className="playa-card-sand rounded-2xl p-8 text-center">
              <p className="text-[var(--playa-night)]/75">Sign in to post a listing to the marketplace.</p>
              <a
                href={marketplaceSignInUrl()}
                className="mt-5 inline-block rounded-full bg-[var(--playa-burnt)] px-6 py-2.5 font-semibold text-[var(--playa-sand)] transition hover:opacity-90"
              >
                Sign in
              </a>
            </div>
          ) : (
            <PostListingForm
              defaultReplyEmail={auth.email}
              onSubmit={async (input, images) => {
                const supabase = supabaseRef.current;
                if (!supabase) throw new Error("Not ready — please retry in a moment.");
                const client = getMarketplaceClient(supabase);
                const { id } = await client.createListing(input);
                // Best-effort image upload — the listing already exists, so a
                // failure shouldn't error/retry (which would duplicate it). Signal
                // a partial upload via the query param instead.
                const { failed } = images.length > 0 ? await uploadListingImages(client, id, images) : { failed: [] };
                router.push(`/marketplace/${id}${failed.length > 0 ? "?photos=incomplete" : ""}`);
              }}
            />
          )}
        </div>
      </section>
    </>
  );
}
