"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";

import type { MarketplaceFlagReason } from "@playaos/api-client";

import { FLAG_REASONS } from "@/lib/marketplace/categories";
import { getMarketplaceClient, marketplaceSignInUrl } from "@/lib/marketplace/client";
import { createMarketplaceSupabaseClient } from "@/lib/marketplace/supabase-browser";

type MarketplaceSupabase = ReturnType<typeof createMarketplaceSupabaseClient>;

const cardClass = "playa-card-sand rounded-2xl p-6";
const buttonClass =
  "rounded-full bg-[var(--playa-burnt)] px-5 py-2 font-semibold text-[var(--playa-sand)] transition hover:opacity-90 disabled:opacity-60";

/**
 * Signed-in contact (reply) + moderation (flag) actions for a listing. Reuses
 * the shared browser Supabase session — the client is created in an effect (not
 * at render) so it never runs during SSR/prerender.
 */
export function ListingActions({ listingId }: { listingId: string }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const supabaseRef = useRef<MarketplaceSupabase | null>(null);

  const [replyState, setReplyState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [flagState, setFlagState] = useState<"idle" | "sending" | "done" | "error">("idle");

  useEffect(() => {
    let cancelled = false;
    try {
      const supabase = createMarketplaceSupabaseClient();
      supabaseRef.current = supabase;
      void supabase.auth
        .getSession()
        .then(({ data, error }) => {
          if (!cancelled) setSignedIn(!error && !!data.session);
        })
        // getSession can reject (e.g. a corrupt session cookie) — degrade to
        // signed-out rather than leaving the card stuck on "Loading…".
        .catch(() => {
          if (!cancelled) setSignedIn(false);
        });
    } catch {
      if (!cancelled) setSignedIn(false);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleReply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const supabase = supabaseRef.current;
    if (!supabase) return;
    const message = String(new FormData(e.currentTarget).get("message") ?? "").trim() || undefined;
    setReplyState("sending");
    try {
      await getMarketplaceClient(supabase).replyToListing(listingId, message);
      setReplyState("sent");
    } catch {
      setReplyState("error");
    }
  }

  async function handleFlag(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const supabase = supabaseRef.current;
    if (!supabase) return;
    const raw = String(new FormData(e.currentTarget).get("reason") ?? "other");
    // Constrain to the known reasons (the select only renders these) — never
    // forward an arbitrary value to the API/DB enum.
    const reason: MarketplaceFlagReason = FLAG_REASONS.some((r) => r.value === raw)
      ? (raw as MarketplaceFlagReason)
      : "other";
    setFlagState("sending");
    try {
      await getMarketplaceClient(supabase).flagListing(listingId, reason);
      setFlagState("done");
    } catch {
      setFlagState("error");
    }
  }

  return (
    <div className="space-y-4">
      <div className={cardClass}>
        <h2 className="font-semibold text-[var(--playa-night)] text-lg">Contact the seller</h2>
        {signedIn === null ? (
          <p className="mt-2 text-[var(--playa-night)]/55 text-sm">Loading…</p>
        ) : !signedIn ? (
          <p className="mt-2 text-[var(--playa-night)]/70 text-sm">
            <a href={marketplaceSignInUrl()} className="font-medium text-[var(--playa-burnt-text)] underline">
              Sign in
            </a>{" "}
            to reply. The seller never sees your email until you send a message.
          </p>
        ) : replyState === "sent" ? (
          <p role="status" className="mt-2 text-[var(--playa-night)]/75 text-sm">
            Sent — the seller will get your message by email.
          </p>
        ) : (
          <form onSubmit={handleReply} className="mt-3 space-y-3">
            <textarea
              name="message"
              aria-label="Message to the seller"
              rows={3}
              maxLength={2000}
              placeholder="Hi — is this still available?"
              className="w-full rounded-xl border border-[var(--playa-night)]/15 bg-white px-4 py-2.5 text-[var(--playa-night)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)]"
            />
            {replyState === "error" ? (
              <p role="alert" className="text-[var(--playa-ember)] text-sm">
                Couldn't send — please try again.
              </p>
            ) : null}
            <button type="submit" disabled={replyState === "sending"} className={buttonClass}>
              {replyState === "sending" ? "Sending…" : "Send reply"}
            </button>
          </form>
        )}
      </div>

      {signedIn && flagState !== "done" ? (
        <form onSubmit={handleFlag} className="flex flex-wrap items-center gap-2 text-[var(--playa-night)]/60 text-sm">
          <span>Report this listing:</span>
          <select
            name="reason"
            aria-label="Reason for reporting"
            className="rounded-full border border-[var(--playa-night)]/15 bg-white px-3 py-1"
          >
            {FLAG_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={flagState === "sending"}
            className="font-medium underline disabled:opacity-60"
          >
            {flagState === "sending" ? "Reporting…" : "Report"}
          </button>
          {flagState === "error" ? (
            <span role="alert" className="text-[var(--playa-ember)]">
              Failed — try again.
            </span>
          ) : null}
        </form>
      ) : flagState === "done" ? (
        <p role="status" className="text-[var(--playa-night)]/55 text-sm">
          Reported — thanks for keeping the marketplace safe.
        </p>
      ) : null}
    </div>
  );
}
