import { redirect } from "next/navigation";
import { MemberDashboard, MemberDuesSummary } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberHome, projectDashboardGates } from "@/lib/playaos/member-dashboard";
import { PayDuesButton } from "./_components/PayDuesButton";

export const dynamic = "force-dynamic";
export default async function MemberHomePage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member");
  const home = await readMemberHome(ctx);
  const preparation = home.bootstrap ? projectDashboardGates(home.bootstrap) : null;
  return (
    <section className="mx-auto max-w-4xl space-y-8 px-2 py-8">
      <MemberDashboard
        data={home.dashboard}
        copy={{ welcome: "Welcome to BRC", subtitle: "Your club status and camp preparation" }}
        links={{ profile: "/member/profile", documents: "/member/documents", shifts: "/member/shifts" }}
        gettingStarted={preparation ? { title: "Camp preparation", items: preparation.items } : undefined}
        nextAction={
          preparation?.next ? (
            <div className="alert alert-info">
              {preparation.next.href ? (
                <a href={preparation.next.href} className="link">
                  Next: {preparation.next.label}
                </a>
              ) : (
                <p>Next: {preparation.next.label}</p>
              )}
            </div>
          ) : undefined
        }
        retry={
          <a href="/member" className="btn btn-outline">
            Reload dashboard
          </a>
        }
      />
      {!home.bootstrap && <p role="status">Camp preparation status is unavailable. Please reload this page.</p>}
      <MemberDuesSummary
        data={home.dues?.data ?? null}
        title="Dues"
        unavailableMessage="Dues are temporarily unavailable. Please reload this page or contact your camp organizers."
        footer={
          home.dues && home.dues.payableAmount !== null && home.dues.payableAmount > 0 ? (
            <PayDuesButton
              amount={home.dues.payableAmount}
              ownerKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${home.year}`}
            />
          ) : undefined
        }
      />
      <a href="/member/dues" className="link">
        View dues and payment history
      </a>
    </section>
  );
}
