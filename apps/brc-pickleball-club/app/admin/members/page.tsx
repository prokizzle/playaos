import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/playaos/session";
import { PageHeader } from "@playaos/ui";

import { listMembers } from "@/lib/playaos/members";
import { sheetdbRowsByEmail, type SheetdbRow } from "@/lib/sheetdb/read";
import { MemberTable } from "./member-table";

export const dynamic = "force-dynamic";

export default async function MembersPage() {
  const ctx = await getSession();
  if (!ctx) redirect("/sign-in?return_to=/admin");
  const [members, sheetdbByEmail] = await Promise.all([
    listMembers(ctx),
    // SheetDB read is best-effort — never block the roster if it's down.
    sheetdbRowsByEmail().catch(() => new Map<string, SheetdbRow>()),
  ]);

  // Flatten the camp-field lookup into a plain object so it can cross the
  // server→client boundary (Maps don't serialize through RSC props).
  const campByEmail: Record<string, SheetdbRow> = {};
  for (const [email, row] of sheetdbByEmail) campByEmail[email] = row;

  return (
    <div>
      <PageHeader title="Members" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <Suspense fallback={<p className="text-court/50">Loading...</p>}>
        <MemberTable members={members} campByEmail={campByEmail} />
      </Suspense>
    </div>
  );
}
