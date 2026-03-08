"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { checkPlanLimit } from "@/lib/gates/plan-limits";
import { addVercelDomain } from "@/lib/vercel/domains";

const schema = z.object({
  orgId: z.string().uuid(),
  customDomain: z.string().min(4).max(253),
});

export async function saveCustomDomain(
  formData: FormData,
): Promise<
  | { success: true; instructions: { cname: { type: string; name: string; value: string } } }
  | { success: false; error: string }
> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { success: false, error: "Invalid input" };

  const { orgId, customDomain } = parsed.data;

  try {
    await checkPlanLimit(orgId, "customDomain");
  } catch (error) {
    if (error instanceof Error) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Plan limit exceeded" };
  }

  // Save to DB first (allows org resolution via custom domain immediately)
  await db.update(organizations).set({ customDomain }).where(eq(organizations.id, orgId));

  // Register with Vercel (async cert provisioning)
  await addVercelDomain(customDomain);

  return {
    success: true,
    instructions: {
      cname: { type: "CNAME", name: "@", value: "cname.vercel-dns.com" },
    },
  };
}
