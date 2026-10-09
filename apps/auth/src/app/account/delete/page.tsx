import { redirect } from "next/navigation";

import { getSupabaseUser } from "../../../lib/supabase/server";
import { deleteAccount } from "./actions";
import { DeleteAccountForm } from "./delete-account-form";

export default async function DeleteAccountPage() {
  if (!(await getSupabaseUser())) redirect("/login?return_to=%2Faccount%2Fdelete");
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="mb-6 font-bold text-3xl">Delete your PlayaOS account</h1>
      <DeleteAccountForm actions={{ deleteAccount }} />
    </main>
  );
}
