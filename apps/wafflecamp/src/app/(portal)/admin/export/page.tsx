import { redirect } from "next/navigation";

export default function ExportRedirect() {
  redirect("/admin/bookkeeping/exports");
}
