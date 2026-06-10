import { getActiveMembers, getCheckinHistory, getPresenceList } from "./actions";
import { CheckinWrapper } from "./checkin-wrapper";

export async function CheckinContent({ orgId }: { orgId: string }) {
  const [presence, members, history] = await Promise.all([getPresenceList(), getActiveMembers(), getCheckinHistory()]);

  return (
    <>
      <div>
        <h1 className="font-bold text-3xl">Camp Check-In</h1>
        <p className="text-base-content/60">Track who is currently in camp</p>
      </div>

      <CheckinWrapper initialPresence={presence} members={members} history={history} orgId={orgId} />
    </>
  );
}
