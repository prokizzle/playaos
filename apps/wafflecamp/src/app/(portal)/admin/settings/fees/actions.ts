"use server";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
export async function updateFeeTier(id: string, formData: FormData): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosFinance()).campSettings.update({
        action: "fee_tier",
        id,
        displayName: String(formData.get("display_name") ?? ""),
        amount: Number(formData.get("amount")),
      });
      invalidate.settingsFees();
    },
    { action: "updateFeeTier" },
  );
}
