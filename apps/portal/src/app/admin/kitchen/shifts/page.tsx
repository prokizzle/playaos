import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";

import { requireEventFeature } from "@/lib/event-features";

export default async function KitchenShiftsPage() {
  await requireAdminContext();
  await requireEventFeature("KitchenManagement", "admin");

  // Kitchen shifts - could filter by shift type in the future
  // For now, just redirect to main shifts page
  redirect("/admin/shifts");
}
