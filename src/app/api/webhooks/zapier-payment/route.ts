import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { payments, profiles } from "@/lib/drizzle/schema/schema";

const payloadSchema = z.object({
  provider: z.enum(["givebutter", "zeffy"]),
  email: z.string().email(),
  amount: z.string(),
  status: z.enum(["succeeded", "failed", "refunded"]),
  orgId: z.string().uuid(),
  description: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const secret = process.env.ZAPIER_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader !== `Bearer ${secret}`) {
    logWarning("Zapier webhook auth failed", { action: "webhook:zapier-payment" });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", details: parsed.error.flatten() }, { status: 422 });
  }

  const { provider, email, amount, status, orgId } = parsed.data;

  try {
    const memberRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.email, email), eq(profiles.orgId, orgId)));

    const member = memberRows[0];
    if (!member) {
      logWarning("Zapier webhook: no member found for email", {
        action: "webhook:zapier-payment",
        extra: { email, orgId, provider },
      });
      return NextResponse.json({ received: true, matched: false });
    }

    const paymentRows = await db
      .select()
      .from(payments)
      .where(and(eq(payments.userId, member.id), eq(payments.orgId, orgId), eq(payments.paymentStatus, "pending")));

    const payment = paymentRows[0];
    if (!payment) {
      logWarning("Zapier webhook: no pending payment found for member", {
        action: "webhook:zapier-payment",
        extra: { memberId: member.id, orgId, provider },
      });
      return NextResponse.json({ received: true, matched: false });
    }

    await db
      .update(payments)
      .set({
        paymentStatus: status,
        ...(status === "succeeded" ? { paymentDate: new Date().toISOString() } : {}),
        ...(status === "refunded" ? { refundedAt: new Date().toISOString() } : {}),
        amount: String(parseFloat(amount)),
      })
      .where(eq(payments.id, payment.id));

    return NextResponse.json({ received: true, matched: true });
  } catch (error) {
    logError(error, { action: "webhook:zapier-payment", extra: { provider, email, orgId } });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
