import type { BikeRentalRequestInput, PlayaOSClient } from "@playaos/api-client";

import { logError } from "@/lib/errors/logger";

/** Member-bound PlayaOS bike operations. Legacy callers retain their existing implementation until the flag flips. */
export function buildMemberBikesDomain(getClient: () => PlayaOSClient) {
  return {
    getFleetStatus(year?: number) {
      return getClient().bikes.memberStatus({ year });
    },
    reserveFleet(bikeTypeId: string, year?: number) {
      return getClient().bikes.reserveForMember({ bikeTypeId, year });
    },
    cancelFleet(id: string) {
      return getClient().bikes.cancelRental(id);
    },
    async requestReservation(input: BikeRentalRequestInput) {
      const result = await getClient().bikeRentals.requestReservation(input);
      return { requestId: result.requestId ?? undefined, status: result.status ?? undefined };
    },
    async getVendorPage(profileId: string) {
      const client = getClient();
      const [catalog, reservations, waiver] = await Promise.allSettled([
        client.bikeRentals.catalog(),
        client.bikeRentals.reservations({ memberId: profileId }),
        client.bikeRentals.waiver(),
      ]);
      for (const result of [catalog, reservations, waiver])
        if (result.status === "rejected") logError(result.reason, { action: "member-bikes.vendor-page" });
      const catalogError = catalog.status === "rejected" || waiver.status === "rejected";
      return {
        catalog:
          catalog.status === "fulfilled" && !catalogError
            ? catalog.value.items.map((item) => ({
                model: item.model,
                bikeType: item.bikeType,
                price: item.price,
                deposit: item.deposit,
                total: item.totalCount,
                ready: item.ready,
              }))
            : [],
        reservations: reservations.status === "fulfilled" ? reservations.value.items : [],
        waiver: waiver.status === "fulfilled" ? waiver.value : { text: "", checkboxes: [] },
        catalogError,
        reservationsError: reservations.status === "rejected",
      };
    },
  };
}
export type MemberBikesDomain = ReturnType<typeof buildMemberBikesDomain>;
