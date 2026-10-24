import { redirect } from "next/navigation";

import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { PreferencesPanel } from "./preferences-panel";

export default async function PreferencesPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) redirect("/login");
  const preferences = await domains.preferences.get(member.id);

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="mb-8 font-bold text-3xl">Preferences</h1>

      <div className="space-y-6">
        <PreferencesPanel preferences={preferences} subjectKey={member.id} />
      </div>
    </div>
  );
}
