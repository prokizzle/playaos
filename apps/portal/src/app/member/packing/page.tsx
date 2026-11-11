import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getResolvedPackingList, toPortalPackingList } from "@playa-os/portal-data/queries/packing";
import { Card } from "@playaos/ui-kit";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { packingShelterScope } from "@/lib/packing-shelter-scope";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { addCustomItem, deleteCustomItem, unpackEverything, updateItemStatus } from "./actions";
import { PackingList } from "./packing-list";
import { UnpackEverythingButton } from "./unpack-everything-button";

function PackingHeader() {
  return (
    <div>
      <h1 className="font-bold text-2xl">Packing List</h1>
      <p className="text-base-content/60">Track your Burning Man packing progress</p>
    </div>
  );
}

export default async function MemberPackingPage() {
  const { supabaseUserId, orgId, profileId, role } = await requireOrgContext();
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  await requireEventFeatureInScope("Packing", orgId, scope.kind === "event" ? scope.event.id : null);

  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="container space-y-6 py-6">
        <PackingHeader />
        <MemberScopeUnavailable scope={scope} action="/member/packing" />
      </div>
    );
  }

  // ADR-071/132: the camp layer is org-wide (it has no event column). Personal status and placements
  // are per year (playa-0i3qp.11.64): every event that year, and every camp, shares them. The scope's
  // year, never the clock, binds the year-keyed reads: checklist status and placements. The shelter
  // filter reads the member's assignment in the scope's event, or the annual year's (playa-0i3qp.11.5.12).
  const token = eventScopeToken(scope);
  const resolved = await getResolvedPackingList({
    supabaseUserId,
    orgId,
    year: scope.year,
    shelterScope: packingShelterScope(scope),
  });
  const { categories, items } = toPortalPackingList(resolved);

  // Keyed by scope: switching events remounts every form, so no draft from one event survives into another.
  return (
    <div key={token} className="container space-y-6 py-6">
      <PackingHeader />
      <div className="space-y-3">
        <p className="text-base-content/60 text-sm">
          {scope.kind === "event" ? `${scope.event.name} uses your ${scope.year} packing status. ` : null}
          Your packing status covers {scope.year}. Every event that year shares it, and so does any other camp you
          belong to. The camp list is shared across events.
        </p>
        <UnpackEverythingButton year={scope.year} actions={{ unpackEverything: unpackEverything.bind(null, token) }} />
      </div>

      <Card>
        <PackingList
          key={token}
          actions={{
            updateItemStatus: updateItemStatus.bind(null, token),
            addCustomItem,
            deleteCustomItem,
          }}
          categories={categories.map((c) => ({ id: c.id, name: c.name, sort_order: c.sortOrder }))}
          items={items.map((item) => ({
            id: item.id,
            category_id: item.categoryId,
            name: item.name,
            notes: item.notes,
            memberNotes: item.memberNotes,
            sort_order: item.sortOrder,
            status: item.status,
            isCustom: item.isCustom,
          }))}
        />
      </Card>
    </div>
  );
}
