import Image from "next/image";
import { redirect } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { getPlayaos } from "@/lib/playaos";
import type { OnboardingChecklist } from "@/lib/playaos/domains/onboarding";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { type ChecklistScope, loadInSelectedScope } from "@/lib/playaos/member-page-scope";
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

interface ChecklistRead {
  data: OnboardingChecklist;
  /** What the actions write with: always a year, plus the selected event when there is one. */
  scope: ChecklistScope;
  /** The selection the page read, compared against the shell's; `undefined` without one. */
  rendered: EventSelectionScope | undefined;
}

async function readChecklist(
  memberToken: string,
  isFirstTimer: boolean,
  scope: ChecklistScope,
): Promise<{ data: OnboardingChecklist; scope: ChecklistScope }> {
  // Checklist reads through the facade (PLA-1189): template items (filtered by first-timer), the
  // scope's progress, and the member's custom items. The writes bind the same scope.
  const data = await getPlayaos(memberToken).onboarding.getChecklist({ isFirstTimer, ...scope });
  return { data, scope };
}

/**
 * Under PlayaOS the checklist reads and writes for the shell's selected event, or the configured camp
 * year without a selection (#2509 review round 5). Before, it read the configured year and wrote the
 * clock year. The legacy backend keeps the clock year it always used.
 */
async function loadChecklist(memberToken: string): Promise<ChecklistRead | "pick"> {
  if (globalBackend() !== "playaos") {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login");
    const { data: profile } = await getProfileById(supabase, user.id, "burning_man_before");
    const read = await readChecklist(memberToken, profile?.burning_man_before === false, {
      year: new Date().getFullYear(),
    });
    return { ...read, rendered: undefined };
  }
  const { domains } = await requirePlayaosMember();
  const [year, profile] = await Promise.all([domains.importantDates.getActiveYear(), domains.members.getById("me")]);
  const isFirstTimer = profile?.burningManBefore === false;
  const loaded = await loadInSelectedScope(domains, (selected) =>
    // The selection as the shell holds it; the configured year only without one (r4560678056).
    readChecklist(memberToken, isFirstTimer, selected ?? { year }),
  );
  if (loaded.kind === "pick") return "pick";
  return { ...loaded.value, rendered: loaded.scope };
}

export default async function MemberChecklistPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");

  const read = await loadChecklist(memberToken);
  if (read === "pick") return <ScopeReloadNotice />;
  const {
    data: { categories, items: allItems },
    scope,
    rendered,
  } = read;

  // The whole page renders inside the shell-scope check (#2522 review): one wrapper, every view.
  return (
    <ShellScopeMatch scope={rendered}>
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
          actions={{
            toggleChecklistItem: toggleChecklistItem.bind(null, scope),
            toggleCustomChecklistItem,
            addCustomChecklistItem: addCustomChecklistItem.bind(null, scope),
            deleteCustomChecklistItem,
          }}
        />
      </div>
    </ShellScopeMatch>
  );
}
