import Image from "next/image";

import { listMemberCustomChecklistItems, listOnboardingProgress } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { checklistCategories, checklistItems, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { getLogoProps } from "@/lib/branding/site-images";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import {
  addCustomChecklistItem,
  deleteCustomChecklistItem,
  toggleChecklistItem,
  toggleCustomChecklistItem,
} from "./actions";
import { Checklist } from "./checklist";
import { checklistScopeFilter } from "./checklist-scope";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  first_timer_only: boolean;
  sort_order: number;
}

export default async function MemberChecklistPage() {
  const logo = getLogoProps();
  const { profileId, orgId, role } = await requireOrgContext();

  // ADR-132: progress belongs to the selected event (or the year's single event, or the annual year).
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Preparation Checklist</h1>
        <MemberScopeUnavailable scope={scope} action="/member/checklist" />
      </div>
    );
  }
  const scopeToken = eventScopeToken(scope);
  const filter = checklistScopeFilter(scope);
  const actions = {
    toggleItem: toggleChecklistItem.bind(null, scopeToken),
    toggleCustomItem: toggleCustomChecklistItem.bind(null, scopeToken),
    addCustomItem: addCustomChecklistItem.bind(null, scopeToken),
    deleteCustomItem: deleteCustomChecklistItem.bind(null, scopeToken),
  };

  // Check if member is a first-timer (never been to Burning Man before)
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { burningManBefore: true },
  });

  const isFirstTimer = profile?.burningManBefore === false;

  // Get categories
  const categoriesData = await dbAdmin.query.checklistCategories.findMany({
    where: eq(checklistCategories.orgId, orgId),
    orderBy: [asc(checklistCategories.sortOrder)],
    columns: { id: true, name: true, sortOrder: true },
  });
  const categories: Category[] = categoriesData.map((c) => ({
    ...c,
    sort_order: c.sortOrder ?? 0,
  }));

  // Get template items (filter first_timer_only based on profile)
  const itemsConditions = [eq(checklistItems.orgId, orgId)];
  if (!isFirstTimer) {
    itemsConditions.push(eq(checklistItems.firstTimerOnly, false));
  }

  const itemsData = await dbAdmin.query.checklistItems.findMany({
    where: and(...itemsConditions),
    orderBy: [asc(checklistItems.sortOrder)],
    columns: {
      id: true,
      categoryId: true,
      name: true,
      notes: true,
      firstTimerOnly: true,
      sortOrder: true,
    },
  });
  const items: Item[] = itemsData.map((i) => ({
    id: i.id,
    category_id: i.categoryId,
    name: i.name,
    notes: i.notes,
    first_timer_only: i.firstTimerOnly ?? false,
    sort_order: i.sortOrder ?? 0,
  }));

  // Get member's progress
  const progressData = await listOnboardingProgress(orgId, { userId: profileId, ...filter });
  const progressMap = new Map(progressData.map((p) => [p.itemId, p.completed]));

  // Get custom items
  const customItemsData = await listMemberCustomChecklistItems(orgId, { userId: profileId, ...filter });

  // Build combined items list
  const templateItems = items.map((item) => ({
    id: item.id,
    category_id: item.category_id,
    name: item.name,
    notes: item.notes,
    first_timer_only: item.first_timer_only,
    completed: progressMap.get(item.id) ?? false,
    isCustom: false,
  }));

  const customItems = customItemsData.map((item) => ({
    id: item.id,
    category_id: item.categoryId,
    name: item.name,
    notes: null,
    first_timer_only: false,
    completed: item.completed ?? false,
    isCustom: true,
  }));

  const allItems = [...templateItems, ...customItems];

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center gap-4">
        <Image
          src={logo.src}
          alt={logo.alt}
          width={1200}
          height={1200}
          className="h-16 w-16 object-contain sm:h-20 sm:w-20"
        />
        <div>
          <h1 className="font-bold text-2xl">Preparation Checklist</h1>
          <p className="text-base-content/60">Track your pre-departure and post-event tasks</p>
        </div>
      </div>

      <Card>
        <Checklist key={scopeToken} categories={categories} items={allItems} actions={actions} />
      </Card>
    </div>
  );
}
