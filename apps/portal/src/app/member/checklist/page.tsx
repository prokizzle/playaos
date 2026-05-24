import Image from "next/image";

import { db } from "@playa-os/db/client";
import {
  checklistCategories,
  checklistItems,
  memberChecklistProgress,
  memberCustomChecklistItems,
  profiles,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq } from "drizzle-orm";

import { getLogoProps } from "@/lib/branding/site-images";

import { Checklist } from "./checklist";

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
  priority: string | null;
  first_timer_only: boolean;
  sort_order: number;
}

export default async function MemberChecklistPage() {
  const logo = getLogoProps();
  const { profileId, orgId } = await requireOrgContext();
  const year = new Date().getFullYear();

  // Check if member is a first-timer (never been to Burning Man before)
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { burningManBefore: true },
  });

  const isFirstTimer = profile?.burningManBefore === false;

  // Get categories
  const categoriesData = await db.query.checklistCategories.findMany({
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

  const itemsData = await db.query.checklistItems.findMany({
    where: and(...itemsConditions),
    orderBy: [asc(checklistItems.sortOrder)],
    columns: {
      id: true,
      categoryId: true,
      name: true,
      notes: true,
      priority: true,
      firstTimerOnly: true,
      sortOrder: true,
    },
  });
  const items: Item[] = itemsData.map((i) => ({
    id: i.id,
    category_id: i.categoryId,
    name: i.name,
    notes: i.notes,
    priority: i.priority,
    first_timer_only: i.firstTimerOnly ?? false,
    sort_order: i.sortOrder ?? 0,
  }));

  // Get member's progress
  const progressData = await db.query.memberChecklistProgress.findMany({
    where: and(
      eq(memberChecklistProgress.userId, profileId),
      eq(memberChecklistProgress.year, year),
      eq(memberChecklistProgress.orgId, orgId),
    ),
    columns: { itemId: true, completed: true },
  });
  const progressMap = new Map(progressData.map((p) => [p.itemId, p.completed]));

  // Get custom items
  const customItemsData = await db.query.memberCustomChecklistItems.findMany({
    where: and(
      eq(memberCustomChecklistItems.userId, profileId),
      eq(memberCustomChecklistItems.year, year),
      eq(memberCustomChecklistItems.orgId, orgId),
    ),
    columns: { id: true, categoryId: true, name: true, completed: true },
  });

  // Build combined items list
  const templateItems = items.map((item) => ({
    id: item.id,
    category_id: item.category_id,
    name: item.name,
    notes: item.notes,
    priority: item.priority,
    first_timer_only: item.first_timer_only,
    completed: progressMap.get(item.id) ?? false,
    isCustom: false,
  }));

  const customItems = customItemsData.map((item) => ({
    id: item.id,
    category_id: item.categoryId,
    name: item.name,
    notes: null,
    priority: null,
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

      <SectionCard>
        <Checklist categories={categories} items={allItems} />
      </SectionCard>
    </div>
  );
}
