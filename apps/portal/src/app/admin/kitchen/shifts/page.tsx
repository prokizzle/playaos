import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";

export default async function KitchenShiftsPage() {
  await requireAdminContext();

  // Kitchen shifts - could filter by shift type in the future
  // For now, just redirect to main shifts page
  redirect("/admin/shifts");
}
