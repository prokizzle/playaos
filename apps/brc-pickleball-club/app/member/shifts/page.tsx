import { redirect } from "next/navigation";
import { MemberShiftOpportunityCard } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberShiftCatalog, MemberShiftYearUnavailableError } from "@/lib/playaos/member-shifts";
import { ShiftSignupButton } from "./_components/ShiftSignupButton";

export const dynamic = "force-dynamic";
export default async function ShiftsPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/shifts");
  let opportunities: Awaited<ReturnType<typeof readMemberShiftCatalog>> = [];
  let unavailableReason: string | null = null;
  try {
    opportunities = await readMemberShiftCatalog(ctx);
  } catch (error) {
    if (!(error instanceof MemberShiftYearUnavailableError)) throw error;
    unavailableReason = error.message;
  }
  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">Shifts</h1>
      <p className="mt-2 text-base-content/60 text-sm">
        One shift is mandatory during the burn, plus Sunday strike. Build week is optional.
      </p>
      {unavailableReason ? (
        <p role="status" className="mt-6 text-base-content/60">
          {unavailableReason}
        </p>
      ) : opportunities.length === 0 ? (
        <p className="mt-6 text-base-content/60">No shifts published yet. Check back closer to the burn.</p>
      ) : (
        <div className="mt-6 grid gap-4">
          {opportunities.map(({ shift, state, capacity }) => (
            <MemberShiftOpportunityCard
              key={shift.id}
              shift={shift}
              capacity={capacity}
              action={<ShiftSignupButton state={state} subjectKey={`${ctx.claims.orgId}:${ctx.claims.profileId}`} />}
            />
          ))}
        </div>
      )}
    </section>
  );
}
