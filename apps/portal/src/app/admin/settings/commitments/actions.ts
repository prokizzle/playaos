"use server";

import { dbAdmin } from "@playa-os/db/client";
import { commitments, memberCommitments } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, isNull, type SQL } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

// The /admin/settings/commitments page gates on hasAdminRole("finance").
// Server actions are independently callable (Next.js exposes them as POST
// endpoints), so each action must re-check the finance role — otherwise a
// non-finance admin could mutate commitments via direct invocation.
async function requireFinanceContext() {
  const ctx = await requireAdminContext();
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    throw new ValidationError("Finance role required.");
  }
  return ctx;
}

/**
 * Re-authorize the scope the page rendered (ADR-132). The token comes from the form, never from
 * the event cookie: another tab may have switched events since render.
 */
async function requireRenderedScope(scopeToken: unknown) {
  const { orgId, profileId, role } = await requireFinanceContext();
  // requireFinanceContext threw unless hasAdminRole("finance") passed.
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, scope };
}

/**
 * Definitions a rendered scope may edit (ADR-129): the event's own rows, or the annual year's
 * rows. Reusable organization definitions (`event_id IS NULL AND year IS NULL`) and other
 * events' rows are never editable from a scoped form.
 */
function ownedByScope(scope: RenderableEventScope): SQL | undefined {
  return scope.kind === "event"
    ? eq(commitments.eventId, scope.event.id)
    : and(eq(commitments.year, scope.year), isNull(commitments.eventId));
}

function scopedCommitment(id: string, orgId: string, scope: RenderableEventScope): SQL | undefined {
  return and(eq(commitments.id, id), eq(commitments.orgId, orgId), ownedByScope(scope));
}

const NAME_REGEX = /^[a-z0-9_]+$/;

type DataType = "integer" | "boolean";

function parseDataType(raw: string | null): DataType {
  if (raw !== "integer" && raw !== "boolean") {
    throw new ValidationError("Data type must be 'integer' or 'boolean'.");
  }
  return raw;
}

// `Number.parseInt("10abc", 10)` returns 10 — silently accepts trailing
// garbage. Require the whole string to be a valid integer literal.
const INT_REGEX = /^-?\d+$/;

function parseOptionalInt(raw: string | null, label: string): number | null {
  if (raw === null || raw === "") {
    return null;
  }
  if (!INT_REGEX.test(raw)) {
    throw new ValidationError(`Invalid integer value for ${label}.`);
  }
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new ValidationError(`Invalid integer value for ${label}.`);
  }
  return parsed;
}

function parseDefaultValue(raw: string | null, dataType: DataType): unknown | null {
  if (raw === null || raw === "") {
    return null;
  }
  if (dataType === "boolean") {
    if (raw === "true") return true;
    if (raw === "false") return false;
    throw new ValidationError("Default value must be 'true' or 'false' for boolean commitments.");
  }
  if (!INT_REGEX.test(raw)) {
    throw new ValidationError("Invalid integer value for default_value.");
  }
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new ValidationError("Invalid integer value for default_value.");
  }
  return parsed;
}

// F2: min <= max, and default within [min, max] when bounds are set.
function validateIntegerBounds(minValue: number | null, maxValue: number | null, defaultValue: unknown): void {
  if (minValue !== null && maxValue !== null && minValue > maxValue) {
    throw new ValidationError("min_value must be <= max_value.");
  }
  if (typeof defaultValue === "number") {
    if (minValue !== null && defaultValue < minValue) {
      throw new ValidationError("default_value must be within min_value..max_value.");
    }
    if (maxValue !== null && defaultValue > maxValue) {
      throw new ValidationError("default_value must be within min_value..max_value.");
    }
  }
}

export async function createCommitment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireRenderedScope(formData.get("scope"));

      const name = ((formData.get("name") as string) ?? "").trim().toLowerCase();
      const displayName = ((formData.get("display_name") as string) ?? "").trim();
      const dataType = parseDataType(formData.get("data_type") as string | null);
      const description = (formData.get("description") as string) || null;
      const minValue = parseOptionalInt(formData.get("min_value") as string | null, "Min value");
      const maxValue = parseOptionalInt(formData.get("max_value") as string | null, "Max value");
      const defaultValue = parseDefaultValue(formData.get("default_value") as string | null, dataType);

      if (!name || !NAME_REGEX.test(name)) {
        throw new ValidationError("Name must be lowercase letters, digits, underscores");
      }
      if (!displayName) {
        throw new ValidationError("Display name is required.");
      }
      if (dataType === "integer") {
        validateIntegerBounds(minValue, maxValue, defaultValue);
      }

      await dbAdmin.insert(commitments).values({
        name,
        displayName,
        description,
        dataType,
        minValue,
        maxValue,
        defaultValue,
        // Event-owned rows keep the event's camp year as provenance; annual rows are year-only.
        eventId: scope.kind === "event" ? scope.event.id : null,
        year: scope.year,
        orgId,
      });

      invalidate.settingsCommitments();
      invalidate.memberPayDues();
    },
    { action: "createCommitment" },
  );
}

export async function updateCommitment(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireRenderedScope(formData.get("scope"));

      const displayName = ((formData.get("display_name") as string) ?? "").trim();
      const dataType = parseDataType(formData.get("data_type") as string | null);
      const description = (formData.get("description") as string) || null;
      const minValue = parseOptionalInt(formData.get("min_value") as string | null, "Min value");
      const maxValue = parseOptionalInt(formData.get("max_value") as string | null, "Max value");
      const defaultValue = parseDefaultValue(formData.get("default_value") as string | null, dataType);

      if (!displayName) {
        throw new ValidationError("Display name is required.");
      }
      if (dataType === "integer") {
        validateIntegerBounds(minValue, maxValue, defaultValue);
      }

      const rows = await dbAdmin
        .update(commitments)
        .set({ displayName, dataType, description, minValue, maxValue, defaultValue })
        .where(scopedCommitment(id, orgId, scope))
        .returning({ id: commitments.id });

      if (!rows.length) {
        throw new NotFoundError("Commitment");
      }

      invalidate.settingsCommitments();
      invalidate.memberPayDues();
    },
    { action: "updateCommitment" },
  );
}

export async function setCommitmentActive(id: string, isActive: boolean, scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireRenderedScope(scopeToken);

      const rows = await dbAdmin
        .update(commitments)
        .set({ isActive })
        .where(scopedCommitment(id, orgId, scope))
        .returning({ id: commitments.id });

      if (!rows.length) {
        throw new NotFoundError("Commitment");
      }

      invalidate.settingsCommitments();
      invalidate.memberPayDues();
    },
    { action: "setCommitmentActive" },
  );
}

export async function deleteCommitment(id: string, scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireRenderedScope(scopeToken);

      // Confirm the row belongs to the rendered scope before disclosing whether it is in use.
      const owned = await dbAdmin
        .select({ id: commitments.id })
        .from(commitments)
        .where(scopedCommitment(id, orgId, scope))
        .limit(1);
      if (!owned.length) {
        throw new NotFoundError("Commitment");
      }

      // Refuse delete when any member_commitments row (scoped to this org)
      // references the commitment — preserves historical integrity. Admins
      // should deactivate instead (setCommitmentActive(id, false)).
      const refs = await dbAdmin
        .select({ id: memberCommitments.id })
        .from(memberCommitments)
        .where(and(eq(memberCommitments.commitmentId, id), eq(memberCommitments.orgId, orgId)))
        .limit(1);

      if (refs.length > 0) {
        throw new ValidationError("This commitment has member values — deactivate it instead of deleting.");
      }

      const rows = await dbAdmin
        .delete(commitments)
        .where(scopedCommitment(id, orgId, scope))
        .returning({ id: commitments.id });

      if (!rows.length) {
        throw new NotFoundError("Commitment");
      }

      invalidate.settingsCommitments();
      invalidate.memberPayDues();
    },
    { action: "deleteCommitment" },
  );
}
