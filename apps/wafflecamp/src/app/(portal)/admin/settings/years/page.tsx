import { redirect } from "next/navigation";

export default function YearsSettingsRedirect() {
  redirect("/admin/bookkeeping/active-year");
}
