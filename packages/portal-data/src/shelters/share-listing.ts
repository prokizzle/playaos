import { buildPublicRlsToken } from "@playa-os/db";
import { dbRls } from "@playa-os/db/client";
import { listings } from "@playa-os/db/schema";

import { randomUUID } from "node:crypto";

/** Camp List base URL from `CAMP_LIST_URL`, without a trailing slash; null when unset or not an http(s) URL. */
function campListBaseUrl(): string | null {
  const raw = process.env.CAMP_LIST_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? raw.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}

/**
 * Optional public housing listing: the authenticated global account owns it, not the camp profile.
 * Returns the listing's Camp List share URL, or null (no listing created) when `CAMP_LIST_URL` is unset.
 */
export async function createShelterShareListing(input: {
  supabaseUserId: string;
  shelterType: string;
  name: string;
  maxOccupants: number;
  askingPrice?: number | null;
}): Promise<string | null> {
  const baseUrl = campListBaseUrl();
  if (!baseUrl) return null;
  const id = randomUUID();
  const subcategories: Record<string, string> = {
    tent: "tent_space",
    shiftpod: "tent_space",
    van: "tent_space",
    car: "tent_space",
    rv: "rv_camper",
    trailer: "rv_camper",
  };
  await dbRls.rls(buildPublicRlsToken({ supabaseUserId: input.supabaseUserId }), (tx) =>
    tx.insert(listings).values({
      id,
      userId: input.supabaseUserId,
      scope: "public",
      category: "housing",
      subcategory: subcategories[input.shelterType] ?? "other",
      title: input.name,
      body: `${input.name} — up to ${input.maxOccupants} occupants`,
      // listings.price is whole dollars (the marketplace card renders it as `$${price}`), not cents.
      price: input.askingPrice == null ? null : Math.round(input.askingPrice),
      replyEmail: `reply-${id}@${new URL(baseUrl).hostname}`,
      status: "active",
    }),
  );
  return `${baseUrl}/housing/${id}`;
}
