import { buildPublicRlsToken } from "@playa-os/db";
import { dbRls } from "@playa-os/db/client";
import { listings } from "@playa-os/db/schema";

import { randomUUID } from "node:crypto";

/** Optional public housing listing: the authenticated global account owns it, not the camp profile. */
export async function createShelterShareListing(input: {
  supabaseUserId: string;
  shelterType: string;
  name: string;
  maxOccupants: number;
  askingPrice?: number | null;
}) {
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
      replyEmail: `reply-${id}@camp-list.example.com`,
      status: "active",
    }),
  );
  const baseUrl = process.env.CAMP_LIST_URL ?? "https://camp-list.example.com";
  return `${baseUrl.replace(/\/$/, "")}/housing/${id}`;
}
