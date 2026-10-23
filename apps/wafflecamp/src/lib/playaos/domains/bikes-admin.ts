import type { AdminBikeOperation, PlayaOSClient } from "@playaos/api-client";

import type { PlayaosBackend } from "../flag";

export interface AdminBikeOperations {
  adminOperation(input: AdminBikeOperation): ReturnType<PlayaOSClient["bikes"]["adminOperation"]>;
}
export function buildAdminBikeOperations(getClient: () => PlayaOSClient, backend: PlayaosBackend): AdminBikeOperations {
  return {
    async adminOperation(input) {
      if (backend === "playaos") return getClient().bikes.adminOperation(input);
      const legacy = await import("./bikes-legacy-writes");
      switch (input.action) {
        case "checkout":
          await legacy.checkoutBike(input.rentalId, input.bikeInventoryId);
          break;
        case "return":
          await legacy.returnBike(input.rentalId, input.depositStatus, input.damageNotes);
          break;
        case "add": {
          const data = new FormData();
          data.set("bike_id", input.bikeId);
          data.set("type_id", input.typeId);
          if (input.notes) data.set("notes", input.notes);
          await legacy.addBikeToInventory(data);
          break;
        }
        case "mark_paid":
          await legacy.markBikeRentalPaid(input.rentalId, input.confirmationNumber);
          break;
        case "bike_status":
          await legacy.updateBikeStatus(input.bikeId, input.status, input.notes);
          break;
        case "rental_status":
          await legacy.updateRentalStatus(input.rentalId, input.status);
          break;
        case "nudge_interest":
          return { success: true, ...(await legacy.nudgeUnansweredBikeInterest()) };
        case "booking_link":
          await legacy.sendBikeBookingLink(input.memberId);
          return { success: true, sent: 1 };
      }
      return { success: true };
    },
  };
}
