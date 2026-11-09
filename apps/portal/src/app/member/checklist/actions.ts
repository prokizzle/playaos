"use server";

import {
  createMemberCustomChecklistItem,
  deleteMemberCustomChecklistItem,
  listMemberCustomChecklistItems,
  type Tx,
  updateMemberCustomChecklistItem,
  upsertOnboardingProgress,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { type ChecklistScopeFilter, checklistScopeFilter } from "./checklist-scope";

/**
 * Re-authorize the scope the page rendered (ADR-132), never the request's current selection, so a
 * checklist opened for one event cannot write into another. Write access refuses archived events.
 */
async function requireChecklistScope(scopeToken: string) {
  const { orgId, profileId, role } = await requireOrgContext();
  const scope = await resolveRenderedEventScope({ orgId, profileId, role }, scopeToken, "mutate_own", {
    ...MEMBER_EVENT_OPTIONS,
    access: "write",
  });
  return { orgId, profileId, filter: checklistScopeFilter(scope) };
}

/**
 * Run a checklist write in one transaction that first locks the event FOR SHARE and refuses an
 * archived one (ADR-132), so an archive cannot land between the check and the write.
 */
async function writeInScope<T>(orgId: string, filter: ChecklistScopeFilter, write: (tx: Tx) => Promise<T>): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    await assertEventWritable(tx, orgId, filter.eventId ?? null);
    return write(tx);
  });
}

/** A personal item from another event or year is reported missing, so a forged id reveals nothing. */
async function requireScopedCustomItem(
  tx: Tx,
  orgId: string,
  profileId: string,
  filter: ChecklistScopeFilter,
  itemId: string,
) {
  const items = await listMemberCustomChecklistItems(orgId, { userId: profileId, ...filter }, tx);
  if (!items.some((item) => item.id === itemId)) throw new NotFoundError("Checklist item");
}

export async function toggleChecklistItem(scopeToken: string, itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, filter } = await requireChecklistScope(scopeToken);
      const result = await writeInScope(orgId, filter, (tx) =>
        upsertOnboardingProgress({ orgId, userId: profileId, itemId, completed, ...filter }, tx),
      );
      if (!result.ok) throw new NotFoundError("Checklist item");

      invalidate.memberChecklist();
      track(profileId, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed });
    },
    { action: "toggleChecklistItem" },
  );
}

export async function addCustomChecklistItem(scopeToken: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, filter } = await requireChecklistScope(scopeToken);

      const name = formData.get("name");
      const categoryId = formData.get("categoryId");
      if (typeof name !== "string" || !name.trim()) throw new ValidationError("Name is required");
      if (typeof categoryId !== "string" || !categoryId) throw new ValidationError("Category is required");

      const row = await writeInScope(orgId, filter, (tx) =>
        createMemberCustomChecklistItem({ orgId, userId: profileId, categoryId, name: name.trim(), ...filter }, tx),
      );
      if (!row) throw new NotFoundError("Checklist category");

      invalidate.memberChecklist();
      track(profileId, EVENTS.CUSTOM_CHECKLIST_ITEM_ADDED, { categoryId });
    },
    { action: "addCustomChecklistItem" },
  );
}

export async function deleteCustomChecklistItem(scopeToken: string, itemId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, filter } = await requireChecklistScope(scopeToken);
      await writeInScope(orgId, filter, async (tx) => {
        await requireScopedCustomItem(tx, orgId, profileId, filter, itemId);
        await deleteMemberCustomChecklistItem({ orgId, userId: profileId, itemId }, tx);
      });

      invalidate.memberChecklist();
      track(profileId, EVENTS.CUSTOM_CHECKLIST_ITEM_DELETED, { itemId });
    },
    { action: "deleteCustomChecklistItem" },
  );
}

export async function toggleCustomChecklistItem(scopeToken: string, itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, filter } = await requireChecklistScope(scopeToken);
      await writeInScope(orgId, filter, async (tx) => {
        await requireScopedCustomItem(tx, orgId, profileId, filter, itemId);
        await updateMemberCustomChecklistItem({ orgId, userId: profileId, itemId, completed }, tx);
      });

      invalidate.memberChecklist();
      track(profileId, EVENTS.CHECKLIST_ITEM_TOGGLED, { itemId, completed, isCustom: true });
    },
    { action: "toggleCustomChecklistItem" },
  );
}
