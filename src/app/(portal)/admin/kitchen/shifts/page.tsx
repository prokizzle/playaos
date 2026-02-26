import { redirect } from "next/navigation";

export default async function KitchenShiftsPage() {
  // Kitchen shifts - could filter by shift type in the future
  // For now, just redirect to main shifts page
  redirect("/admin/shifts");
}
