import Link from "next/link";
import { redirect } from "next/navigation";

import { AlertTriangle, Mail } from "lucide-react";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { CreateShelterForm, type CreateShelterFormActions } from "@/components/shelters/create-shelter-form";
import { PendingInviteCard } from "@/components/shelters/pending-invite-card";
import { ShelterCard, type ShelterCardActions } from "@/components/shelters/shelter-card";
import { getPlayaos } from "@/lib/playaos";
import { hrefInScope } from "@/lib/playaos/event-selection";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { getMemberToken } from "@/lib/playaos/token";

import {
  createShelter,
  deleteShelter,
  inviteToShelter,
  joinShelter,
  leaveShelter,
  listShelterInviteCandidates,
  respondToInvite,
  updateShelter,
} from "./actions";

export default async function MemberShelterPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const domains = getPlayaos(token);
  const user = await domains.session.getCurrentMember();
  if (!user) redirect("/login");
  // The shell's selected event (#2509 review round 5), sent as the pair it is (r4560678056); the clock
  // year is used only without a selection, as on main.
  const loaded = await loadInSelectedScope(domains, (scope) =>
    domains.shelters.getMemberPage(user.id, new Date().getFullYear(), scope),
  );
  if (loaded.kind === "pick") return <ScopeReloadNotice />;
  const { scope } = loaded;
  const { currentShelter, availableShelters, pendingInvites, shelterGate } = loaded.value;

  // Every action is bound to the scope this page read, so it writes where the page showed.
  const shelterActions: ShelterCardActions = {
    join: joinShelter.bind(null, scope),
    leave: leaveShelter.bind(null, scope),
    update: updateShelter.bind(null, scope),
    delete: deleteShelter.bind(null, scope),
    invite: {
      invite: inviteToShelter.bind(null, scope),
      listCandidates: listShelterInviteCandidates.bind(null, scope),
    },
  };

  const createShelterActions: CreateShelterFormActions = {
    create: createShelter.bind(null, scope),
  };

  const hasRvRequirements = shelterGate.status === "locked" && shelterGate.requirements.length > 0;

  return (
    <ShellScopeMatch scope={scope}>
      <div className="container space-y-8 py-6">
        <h1 className="font-bold text-2xl">Shelter</h1>

        {/* RV Requirements Warning */}
        {hasRvRequirements && (
          <div role="alert" className="alert alert-error">
            <AlertTriangle className="h-4 w-4" />
            <div>
              <h3 className="font-bold">RV Requirements Incomplete</h3>
              <div className="text-sm">
                <p className="mb-2">Complete these requirements before your RV can be placed:</p>
                <ul className="list-inside list-disc space-y-1">
                  {shelterGate.requirements
                    .filter((r) => r.status !== "complete")
                    .map((r) => (
                      <li key={r.id}>
                        {r.label}
                        {r.actionUrl && (
                          <>
                            {" — "}
                            <Link href={hrefInScope(r.actionUrl, scope)} className="underline">
                              {r.actionLabel}
                            </Link>
                          </>
                        )}
                      </li>
                    ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Pending Invitations */}
        {(pendingInvites?.length ?? 0) > 0 && (
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 font-semibold text-lg">
              <Mail className="h-5 w-5" />
              Shelter Invitations
            </h2>
            {pendingInvites?.map((invite) => {
              const shelter = invite.shelter;
              return (
                <PendingInviteCard
                  key={invite.id}
                  assignmentId={invite.id}
                  shelterName={shelter.name || `${shelter.ownerName}'s Shelter`}
                  shelterType={shelter.shelterType}
                  ownerName={shelter.ownerName || "Unknown"}
                  respond={respondToInvite.bind(null, scope)}
                />
              );
            })}
          </div>
        )}

        {currentShelter ? (
          <div className="space-y-4">
            <h2 className="font-semibold text-lg">Your Shelter</h2>
            <ShelterCard shelter={currentShelter} currentMemberId={user.id} mode="view" actions={shelterActions} />
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h2 className="mb-4 font-semibold text-lg">Create Your Own Shelter</h2>
              <CreateShelterForm actions={createShelterActions} />
            </div>
            <div>
              <h2 className="mb-4 font-semibold text-lg">Or Join an Existing Shelter</h2>
              <div className="space-y-4">
                {availableShelters?.map((s) => (
                  <ShelterCard key={s.id} shelter={s} currentMemberId={user.id} mode="join" actions={shelterActions} />
                ))}
                {!availableShelters?.length && <p className="text-base-content/60">No shelters available yet.</p>}
              </div>
            </div>
          </div>
        )}
      </div>
    </ShellScopeMatch>
  );
}
