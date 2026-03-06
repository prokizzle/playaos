import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { and, gt } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { duesPayments } from "@/lib/drizzle/schema/schema";

export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = request.nextUrl.searchParams.get("since");

  const conditions = [];
  if (since) conditions.push(gt(duesPayments.createdAt, since));

  const payments = await db.query.duesPayments.findMany({
    where: conditions.length > 0 ? and(...conditions) : undefined,
    limit: 100,
  });

  return NextResponse.json({ data: payments, timestamp: new Date().toISOString() });
}
