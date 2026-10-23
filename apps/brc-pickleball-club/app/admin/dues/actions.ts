// app/admin/dues/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";

type Result = { ok: true; reason?: string } | { ok: false; reason: string };

export async function createDuesRecord(
  _prev: Result,
  formData: FormData,
): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const userId = String(formData.get("userId") ?? "").trim();
  const amount = Number(formData.get("amount"));
  const paymentMethod = String(formData.get("paymentMethod") ?? "").trim() || undefined;

  if (!userId) return { ok: false, reason: "Select a member." };
  if (!amount || amount <= 0) return { ok: false, reason: "Enter a valid amount." };

  try {
    await playaos.admin.dues.create(
      { userId, amount, paymentMethod },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/admin/dues");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not create dues record." };
  }
}

export async function updateDuesRecord(
  _prev: Result,
  formData: FormData,
): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const id = String(formData.get("id") ?? "").trim();
  const amount = Number(formData.get("amount")) || undefined;
  const paymentStatus = String(formData.get("paymentStatus") ?? "").trim() || undefined;

  if (!id) return { ok: false, reason: "Missing record." };

  try {
    await playaos.admin.dues.update(
      id,
      { amount, paymentStatus },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/admin/dues");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not update dues record." };
  }
}
