import { logInfo } from "@/lib/errors/logger";

interface CampListListing {
  listingId: string;
  shareUrl: string;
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

  return {
    listingId: "stub",
    shareUrl: "https://camp-list.example.com/housing/stub",
  };
}
