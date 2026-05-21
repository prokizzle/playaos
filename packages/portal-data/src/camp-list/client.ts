import { logInfo } from "@playa-os/portal-infra/errors/logger";

interface CampListListing {
  listingId: string;
  shareUrl: string;
}

/**
 * Resolve the Camp List host from env. Defaults to a generic placeholder so this
 * shared package doesn't leak a specific camp's branding.
 */
function getCampListHost(): string {
  return process.env.CAMP_LIST_HOST ?? process.env.NEXT_PUBLIC_CAMP_LIST_HOST ?? "camp-list.example.com";
}

/**
 * Create a housing listing on Camp List.
 * Currently a stub — logs a warning and returns a placeholder.
 * Real API integration will be wired when Camp List API is documented.
 */
export async function createCampListShelterListing(options: {
  shelterType: string;
  ownerName: string;
  description?: string;
  askingPrice?: number;
}): Promise<CampListListing> {
  logInfo("[Camp List] stub — API not yet connected", {
    action: "createCampListShelterListing",
    extra: { shelterType: options.shelterType },
  });

  // Web Crypto API — works in both Node 18+ and browsers, so this module is
  // safe to import from client components via the root shim.
  const listingId = `stub-${globalThis.crypto.randomUUID()}`;
  return {
    listingId,
    shareUrl: `https://${getCampListHost()}/housing/${listingId}`,
  };
}
