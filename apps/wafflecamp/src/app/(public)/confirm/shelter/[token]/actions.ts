"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { decide } from "@/lib/playaos/signed-shelter-confirmation";

export async function confirmShelterRequest(token: string) {
  return withErrorHandling(() => decide(token, { approved: true }), { action: "confirmShelterRequest" });
}

export async function declineShelterRequest(token: string) {
  return withErrorHandling(() => decide(token, { approved: false }), { action: "declineShelterRequest" });
}
