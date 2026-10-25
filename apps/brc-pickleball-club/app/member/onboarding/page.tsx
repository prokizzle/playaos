import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberOnboarding } from "@/lib/playaos/member-onboarding";
import { MemberPreparation } from "./_components/MemberPreparation";

export const dynamic = "force-dynamic";

export default async function MemberOnboardingPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/onboarding");
  const snapshot = await readMemberOnboarding(ctx);
  return (
    <MemberPreparation
      snapshot={snapshot}
      subjectKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${snapshot.year}`}
    />
  );
}
