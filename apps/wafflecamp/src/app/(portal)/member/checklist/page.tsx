import Image from "next/image";
import { redirect } from "next/navigation";

import { getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getMemberToken } from "@/lib/playaos/token";
import { getProfileById } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

import {
  addCustomChecklistItem,
  deleteCustomChecklistItem,
  toggleChecklistItem,
  toggleCustomChecklistItem,
} from "./actions";
import { Checklist } from "./checklist";

export default async function MemberChecklistPage() {
  let year = new Date().getFullYear();
  const isFirstTimer = await (async () => {
    if (globalBackend() === "playaos") {
      const { domains } = await requirePlayaosMember();
      year = await domains.importantDates.getActiveYear();
      const profile = await domains.members.getById("me");
      return profile?.burningManBefore === false;
    }
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");
    const { data: profile } = await getProfileById(supabase, user.id, "burning_man_before");
    return profile?.burning_man_before === false;
  })();

  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");

  // Checklist reads through the facade (PLA-1189): template items (filtered by
  // first-timer), this year's progress, and the member's custom items.
  const { categories, items: allItems } = await getPlayaos(memberToken).onboarding.getChecklist({
    isFirstTimer,
    year,
  });

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center gap-4">
        <Image
          src="/images/mascots/acid-cat-7.webp"
          alt=""
          width={1200}
          height={1200}
          className="h-16 w-16 object-contain sm:h-20 sm:w-20"
        />
        <div>
          <h1 className="font-bold text-2xl">Preparation Checklist</h1>
          <p className="text-base-content/60">Track your pre-departure and post-event tasks</p>
        </div>
      </div>

      <Checklist
        categories={categories}
        items={allItems}
        actions={{ toggleChecklistItem, toggleCustomChecklistItem, addCustomChecklistItem, deleteCustomChecklistItem }}
      />
    </div>
  );
}
