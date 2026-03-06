import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { and, gt } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { notificationLog } from "@/lib/drizzle/schema/schema";

export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = request.nextUrl.searchParams.get("since");

  const conditions = [];
  if (since) conditions.push(gt(notificationLog.createdAt, since));

  const notifications = await db.query.notificationLog.findMany({
    where: conditions.length > 0 ? and(...conditions) : undefined,
    limit: 100,
  });

  return NextResponse.json({ data: notifications, timestamp: new Date().toISOString() });
}
