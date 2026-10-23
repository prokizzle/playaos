// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createClient } from "@/lib/supabase/server";

export async function updateFeeTier(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const displayName = formData.get("display_name") as string;
      const amount = parseFloat(formData.get("amount") as string);

      const { error } = await supabase.from("fee_tiers").update({ display_name: displayName, amount }).eq("id", id);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.settingsFees();
    },
    { action: "updateFeeTier" },
  );
}
