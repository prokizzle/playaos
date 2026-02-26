import { getActiveMembers, getCheckinHistory, getPresenceList } from "./actions";
import { CheckinWrapper } from "./checkin-wrapper";

export default async function CheckinPage() {
  const [presence, members, history] = await Promise.all([getPresenceList(), getActiveMembers(), getCheckinHistory()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Camp Check-In</h1>
        <p className="text-base-content/60">Track who is currently in camp</p>
      </div>

      <CheckinWrapper initialPresence={presence} members={members} history={history} />
    </div>
  );
}
