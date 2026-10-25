import { redirect } from "next/navigation";
import { MemberDuesSummary } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberDues } from "@/lib/playaos/member-dues";
import { PayDuesButton } from "../_components/PayDuesButton";
export const dynamic = "force-dynamic";
export default async function MemberDuesPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/dues");
  const dues = await readMemberDues(ctx).catch(() => null);
  return (
    <section className="mx-auto max-w-4xl space-y-6 px-2 py-8">
      <h1 className="font-display text-3xl uppercase">Camp dues</h1>
      <MemberDuesSummary
        data={dues?.data ?? null}
        unavailableMessage="Dues are temporarily unavailable. Please reload this page or contact your camp organizers."
        footer={
          dues && dues.payableAmount !== null && dues.payableAmount > 0 ? (
            <PayDuesButton
              amount={dues.payableAmount}
              ownerKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${dues.data.year}`}
            />
          ) : undefined
        }
      />
      {!dues && (
        <a href="/member/dues" className="btn btn-outline">
          Reload dues
        </a>
      )}
      <a href="/member" className="link">
        Back to member home
      </a>
    </section>
  );
}
