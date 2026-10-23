// app/schedule/[token]/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { bookSlot, cancelBooking } from "@/lib/playaos/scheduling";
import type { BookResult } from "./form-state";

export async function book(
  _prev: BookResult,
  formData: FormData,
): Promise<BookResult> {
  const token = String(formData.get("token") ?? "");
  const slotUtcStart = String(formData.get("slotUtcStart") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();

  if (!token || !slotUtcStart) return { ok: false, reason: "Invalid request." };
  if (!name) return { ok: false, reason: "Name is required." };
  if (!email) return { ok: false, reason: "Email is required." };

  try {
    await bookSlot(token, { slotUtcStart, name, email });
    revalidatePath(`/schedule/${token}`);
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not book this slot. Please try again." };
  }
}

export async function cancel(
  _prev: BookResult,
  formData: FormData,
): Promise<BookResult> {
  const token = String(formData.get("token") ?? "");
  if (!token) return { ok: false, reason: "Invalid request." };

  try {
    await cancelBooking(token);
    revalidatePath(`/schedule/${token}`);
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not cancel. Please try again." };
  }
}
