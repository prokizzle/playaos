"use client";

import type { MouseEvent, ReactNode } from "react";

/**
 * Builds a Givebutter donate URL, appending the PlayaOS tracking params so the
 * inbound webhook can attribute the payment to a member. Mirrors the server-side
 * `buildPaymentUrl` contract: Givebutter forwards `utm_source` and
 * `playaos_member` query params into the webhook payload's `custom_fields`, where
 * `extractGivebutterProfileId` reads `playaos_member`.
 */
export function buildGivebutterDonateUrl(campaignUrl: string, profileId?: string): string {
  // Resolve against the current origin so a relative or lenient campaignUrl
  // doesn't throw a TypeError from the URL constructor.
  const base = typeof window === "undefined" ? undefined : window.location.href;
  const url = new URL(campaignUrl, base);
  url.searchParams.set("utm_source", "playaos");
  if (profileId) {
    url.searchParams.set("playaos_member", profileId);
  }
  return url.toString();
}

export interface GivebutterDonateButtonProps {
  /** The camp's Givebutter campaign / donate page URL. */
  campaignUrl: string;
  /** PlayaOS profile id of the donor; attributed to the payment when present. */
  profileId?: string;
  /** Button label. Defaults to "Donate". */
  children?: ReactNode;
  className?: string;
  /**
   * Called with the resolved donate URL when the donate flow is launched. Fires on
   * click; a popup-blocked state is not detectable because the window is opened with
   * `noopener` (which makes `window.open` return `null` even on success).
   */
  onOpen?: (url: string) => void;
}

/**
 * Opens the camp's Givebutter donation flow in a new window, tagged with the
 * donor's PlayaOS profile so the payment is attributed on the inbound webhook.
 * Dependency-free — no Givebutter embed script required.
 */
export function GivebutterDonateButton({
  campaignUrl,
  profileId,
  children,
  className,
  onOpen,
}: GivebutterDonateButtonProps) {
  function handleClick(_event: MouseEvent<HTMLButtonElement>) {
    const url = buildGivebutterDonateUrl(campaignUrl, profileId);
    window.open(url, "_blank", "noopener,noreferrer");
    onOpen?.(url);
  }

  return (
    <button type="button" className={className} onClick={handleClick}>
      {children ?? "Donate"}
    </button>
  );
}
