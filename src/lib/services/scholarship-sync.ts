/**
 * Scholarship ↔ Discount Code sync helpers.
 *
 * Used by scholarship admin actions and the GiveButter webhook to keep a
 * scholarship's linked discount_code in sync (active/inactive, usage count,
 * discounts_applied row).
 *
 * Accepts `unknown` supabase client and casts internally — callers already use
 * various untyped client shapes, so a flexible parameter avoids type mismatches.
 */

// Internal shape we cast to
type SupabaseShape = {
  from: (table: string) => {
    update: (data: Record<string, unknown>) => {
      eq: (col: string, val: unknown) => Promise<{ error: { message: string } | null }>;
    };
    upsert: (
      data: Record<string, unknown>,
      opts?: { onConflict: string },
    ) => Promise<{ error: { message: string } | null }>;
  };
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
};

/**
 * Mark a discount code as used: deactivate it, bump usage count, and record
 * in discounts_applied.
 */
export async function syncDiscountCodeUsage(supabase: unknown, discountCodeId: string, userId: string, year: number) {
  const client = supabase as SupabaseShape;

  // 1. Deactivate the code
  await deactivateDiscountCode(supabase, discountCodeId);

  // 2. Increment usage count via RPC
  await client.rpc("increment_discount_code_usage", { code_id: discountCodeId });

  // 3. Upsert discounts_applied row
  await client.from("discounts_applied").upsert(
    {
      user_id: userId,
      year,
      discount_code_id: discountCodeId,
      applied_at: new Date().toISOString(),
    },
    { onConflict: "user_id,year,discount_code_id" },
  );
}

/**
 * Deactivate a discount code (set is_active = false).
 */
export async function deactivateDiscountCode(supabase: unknown, discountCodeId: string) {
  const client = supabase as SupabaseShape;
  await client.from("discount_codes").update({ is_active: false }).eq("id", discountCodeId);
}

/**
 * Reactivate a discount code (set is_active = true).
 * Used when a scholarship status is reverted back to "assigned".
 */
export async function reactivateDiscountCode(supabase: unknown, discountCodeId: string) {
  const client = supabase as SupabaseShape;
  await client.from("discount_codes").update({ is_active: true }).eq("id", discountCodeId);
}
