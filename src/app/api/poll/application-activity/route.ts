import { type NextRequest, NextResponse } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { and, gt } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { applicationAuditLogs, applicationMessages } from "@/lib/drizzle/schema/schema";

export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = request.nextUrl.searchParams.get("since");

  const auditConditions = [];
  const messageConditions = [];
  if (since) {
    auditConditions.push(gt(applicationAuditLogs.createdAt, since));
    messageConditions.push(gt(applicationMessages.createdAt, since));
  }

  const [auditLogs, messages] = await Promise.all([
    db.query.applicationAuditLogs.findMany({
      where: auditConditions.length > 0 ? and(...auditConditions) : undefined,
      limit: 100,
    }),
    db.query.applicationMessages.findMany({
      where: messageConditions.length > 0 ? and(...messageConditions) : undefined,
      limit: 100,
    }),
  ]);

  return NextResponse.json({
    data: { auditLogs, messages },
    timestamp: new Date().toISOString(),
  });
}
