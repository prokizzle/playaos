"use client";

import { useState, useTransition } from "react";

import {
  PROFILE_ELIGIBILITY_FIELDS,
  type ProfileEligibilityField,
} from "@playa-os/portal-data/contracts/profile-eligibility-fields";
import {
  COMPARISON_OPS,
  PROFILE_EQUALITY_OPS,
  PROFILE_INCLUSION_OPS,
  type TierEligibilityRule,
  tierEligibilityRule,
} from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import { Button } from "@playaos/ui-kit";

type CommitmentDef = {
  id: string;
  name: string;
  displayName: string;
  dataType: "integer" | "boolean";
  isActive: boolean;
};
type AddOnDef = {
  id: string;
  name: string;
  displayName: string;
  isActive: boolean;
  countsForTierEligibility: boolean;
};

export interface RuleBuilderProps {
  tierId: string;
  initialRules: TierEligibilityRule[];
  profileFields?: ReadonlyArray<ProfileEligibilityField>;
  commitments: CommitmentDef[];
  addOns: AddOnDef[];
  saveAction: (rulesJson: string) => Promise<{ success: boolean; error?: string }>;
}

type Source = "profile" | "commitment" | "add_on";

// Draft rule shape — broader than TierEligibilityRule so the user can build it
// incrementally. We validate via Zod before saving.
interface DraftRule {
  source: Source;
  profileField?: string;
  commitmentField?: string;
  addOnId?: string;
  addOnIds?: string[];
  op?: string;
  value?: unknown;
}

function profileFieldByName(
  fields: ReadonlyArray<ProfileEligibilityField>,
  name: string | undefined,
): ProfileEligibilityField | undefined {
  if (!name) return undefined;
  return fields.find((f) => f.field === name);
}

function commitmentByName(commitments: CommitmentDef[], name: string | undefined): CommitmentDef | undefined {
  if (!name) return undefined;
  return commitments.find((c) => c.name === name);
}

function addOnById(addOns: AddOnDef[], id: string | undefined): AddOnDef | undefined {
  if (!id) return undefined;
  return addOns.find((a) => a.id === id);
}

function ruleSummary(
  rule: TierEligibilityRule,
  profileFields: ReadonlyArray<ProfileEligibilityField>,
  commitments: CommitmentDef[],
  addOns: AddOnDef[],
): string {
  if (rule.source === "profile") {
    const f = profileFieldByName(profileFields, rule.field);
    const label = f?.label ?? rule.field;
    if (rule.op === "in" || rule.op === "not_in") {
      const arr = rule.value as unknown[];
      const display = arr.map((v) => f?.enumValues?.find((e) => e.value === v)?.label ?? String(v)).join(", ");
      return `Profile · ${label} ${rule.op} [${display}]`;
    }
    const v = rule.value;
    const display = f?.enumValues?.find((e) => e.value === v)?.label ?? String(v);
    return `Profile · ${label} ${rule.op} ${display}`;
  }
  if (rule.source === "commitment") {
    const c = commitmentByName(commitments, rule.field);
    const label = c?.displayName ?? rule.field;
    return `Commitment · ${label} ${rule.op} ${String(rule.value)}`;
  }
  // add_on
  if (rule.op === "any_purchased") {
    const labels = rule.addOnIds.map((id) => addOnById(addOns, id)?.displayName ?? id).join(", ");
    return `Add-on · any of [${labels}] purchased`;
  }
  const label = addOnById(addOns, rule.addOnId)?.displayName ?? rule.addOnId;
  return `Add-on · ${label} ${rule.op === "purchased" ? "purchased" : "not purchased"}`;
}

function draftToRule(
  draft: DraftRule,
  profileFields: ReadonlyArray<ProfileEligibilityField>,
  commitments: CommitmentDef[],
): TierEligibilityRule | { error: string } {
  if (draft.source === "profile") {
    const field = draft.profileField;
    const op = draft.op;
    if (!field || !op) return { error: "Select a field and an operator." };
    const def = profileFieldByName(profileFields, field);
    if (!def) return { error: "Unknown profile field." };
    if (op === "in" || op === "not_in") {
      if (def.type === "boolean") return { error: "Boolean profile fields only support eq/neq." };
      const arr = Array.isArray(draft.value) ? draft.value : [];
      if (arr.length === 0) return { error: "Select at least one value." };
      return { source: "profile", field, op, value: arr };
    }
    if (op === "eq" || op === "neq") {
      if (def.type === "boolean") {
        if (typeof draft.value !== "boolean") return { error: "Pick true or false." };
        return { source: "profile", field, op, value: draft.value };
      }
      if (draft.value === undefined || draft.value === "") return { error: "Pick a value." };
      return { source: "profile", field, op, value: draft.value };
    }
    return { error: "Invalid operator." };
  }
  if (draft.source === "commitment") {
    const field = draft.commitmentField;
    const op = draft.op;
    if (!field || !op) return { error: "Select a commitment and an operator." };
    const def = commitmentByName(commitments, field);
    if (!def) return { error: "Unknown commitment." };
    if (def.dataType === "boolean") {
      if (op !== "eq" && op !== "neq") return { error: "Boolean commitments only support eq/neq." };
      if (typeof draft.value !== "boolean") return { error: "Pick true or false." };
      return { source: "commitment", field, op: op as (typeof COMPARISON_OPS)[number], value: draft.value };
    }
    // integer
    const n = typeof draft.value === "number" ? draft.value : Number(draft.value);
    if (!Number.isFinite(n)) return { error: "Enter a number." };
    return { source: "commitment", field, op: op as (typeof COMPARISON_OPS)[number], value: n };
  }
  // add_on
  const op = draft.op;
  if (!op) return { error: "Select an operator." };
  if (op === "any_purchased") {
    const ids = draft.addOnIds ?? [];
    if (ids.length === 0) return { error: "Select at least one add-on." };
    return { source: "add_on", op: "any_purchased", addOnIds: ids };
  }
  if (op === "purchased" || op === "not_purchased") {
    const id = draft.addOnId;
    if (!id) return { error: "Select an add-on." };
    return { source: "add_on", op, addOnId: id };
  }
  return { error: "Invalid operator." };
}

const emptyDraft: DraftRule = { source: "profile" };

export function RuleBuilder({
  tierId,
  initialRules,
  profileFields = PROFILE_ELIGIBILITY_FIELDS,
  commitments,
  addOns,
  saveAction,
}: RuleBuilderProps) {
  const [rules, setRules] = useState<TierEligibilityRule[]>(initialRules);
  const [draft, setDraft] = useState<DraftRule>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fieldId = (suffix: string) => `rule_${tierId}_${suffix}`;

  function resetDraft() {
    setDraft(emptyDraft);
    setError(null);
  }

  function handleAddRule() {
    const result = draftToRule(draft, profileFields, commitments);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    const parsed = tierEligibilityRule.safeParse(result);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid rule.");
      return;
    }
    setRules((prev) => [...prev, parsed.data]);
    resetDraft();
    setSaveMessage(null);
  }

  function handleRemove(index: number) {
    setRules((prev) => prev.filter((_, i) => i !== index));
    setSaveMessage(null);
  }

  function handleSave() {
    setError(null);
    setSaveMessage(null);
    startTransition(async () => {
      const result = await saveAction(JSON.stringify(rules));
      if (!result.success) {
        setError(result.error ?? "Save failed.");
      } else {
        setSaveMessage("Saved.");
      }
    });
  }

  const profileField = profileFieldByName(profileFields, draft.profileField);
  const commitmentDef = commitmentByName(commitments, draft.commitmentField);
  const commitmentIsBoolean = commitmentDef?.dataType === "boolean";

  // Display lists include inactive defs so existing rules render with their
  // displayName. The "Add rule" pickers only surface active defs; add-on rule
  // references additionally require counts_for_tier_eligibility=true.
  const activeCommitments = commitments.filter((c) => c.isActive);
  const activeAddOns = addOns.filter((a) => a.isActive);
  const eligibilityAddOns = activeAddOns.filter((a) => a.countsForTierEligibility);

  return (
    <div className="space-y-4 rounded-lg border border-base-300 bg-base-100 p-4" data-testid="rule-builder">
      <div>
        <h3 className="font-semibold text-sm">Eligibility rules</h3>
        <p className="text-base-content/60 text-xs">All rules must pass for a member to select this tier.</p>
      </div>

      {rules.length === 0 ? (
        <p className="text-base-content/60 text-xs italic">No rules — this tier is available to everyone.</p>
      ) : (
        <ul className="space-y-2">
          {rules.map((rule, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: rules have no stable id; order edits force re-render of removed-row anyway
              key={`rule-${i}-${rule.source}`}
              className="flex items-start justify-between gap-2 rounded bg-base-200 p-2 text-sm"
              data-testid="rule-row"
            >
              <span>{ruleSummary(rule, profileFields, commitments, addOns)}</span>
              <button
                type="button"
                onClick={() => handleRemove(i)}
                className="btn btn-ghost btn-xs"
                aria-label={`Remove rule ${i + 1}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2 rounded border border-base-300 border-dashed p-3">
        <p className="font-medium text-xs">Add rule</p>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={fieldId("source")}>
            Source
          </label>
          <select
            id={fieldId("source")}
            className="select select-bordered select-sm w-full bg-base-200"
            value={draft.source}
            onChange={(e) => setDraft({ source: e.target.value as Source })}
          >
            <option value="profile">Profile attribute</option>
            <option value="commitment">Commitment</option>
            <option value="add_on">Add-on</option>
          </select>
        </fieldset>

        {draft.source === "profile" && (
          <>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={fieldId("profile_field")}>
                Field
              </label>
              <select
                id={fieldId("profile_field")}
                className="select select-bordered select-sm w-full bg-base-200"
                value={draft.profileField ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    profileField: e.target.value || undefined,
                    op: undefined,
                    value: undefined,
                  }))
                }
              >
                <option value="">Select…</option>
                {profileFields.map((f) => (
                  <option key={f.field} value={f.field}>
                    {f.label}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={fieldId("profile_op")}>
                Operator
              </label>
              <select
                id={fieldId("profile_op")}
                className="select select-bordered select-sm w-full bg-base-200"
                value={draft.op ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, op: e.target.value || undefined, value: undefined }))}
                disabled={!draft.profileField}
              >
                <option value="">Select…</option>
                {/* Boolean profile fields only support eq/neq — in/not_in is meaningless for a single boolean. */}
                {(profileField?.type === "boolean"
                  ? PROFILE_EQUALITY_OPS
                  : [...PROFILE_EQUALITY_OPS, ...PROFILE_INCLUSION_OPS]
                ).map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            </fieldset>
            {profileField?.type === "enum" && draft.op && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={fieldId("profile_value")}>
                  Value{draft.op === "in" || draft.op === "not_in" ? "s (multi-select)" : ""}
                </label>
                {draft.op === "in" || draft.op === "not_in" ? (
                  <select
                    id={fieldId("profile_value")}
                    multiple
                    className="select select-bordered min-h-24 w-full bg-base-200"
                    value={Array.isArray(draft.value) ? (draft.value as string[]) : []}
                    onChange={(e) => {
                      const selected = Array.from(e.target.selectedOptions).map((o) => o.value);
                      setDraft((d) => ({ ...d, value: selected }));
                    }}
                  >
                    {profileField.enumValues?.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    id={fieldId("profile_value")}
                    className="select select-bordered select-sm w-full bg-base-200"
                    value={typeof draft.value === "string" ? draft.value : ""}
                    onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))}
                  >
                    <option value="">Select…</option>
                    {profileField.enumValues?.map((v) => (
                      <option key={v.value} value={v.value}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                )}
              </fieldset>
            )}
            {profileField?.type === "boolean" && draft.op && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={fieldId("profile_value")}>
                  Value
                </label>
                <select
                  id={fieldId("profile_value")}
                  className="select select-bordered select-sm w-full bg-base-200"
                  value={draft.value === true ? "true" : draft.value === false ? "false" : ""}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      value: e.target.value === "true" ? true : e.target.value === "false" ? false : undefined,
                    }))
                  }
                >
                  <option value="">Select…</option>
                  <option value="true">True</option>
                  <option value="false">False</option>
                </select>
              </fieldset>
            )}
          </>
        )}

        {draft.source === "commitment" && (
          <>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={fieldId("commitment_field")}>
                Commitment
              </label>
              <select
                id={fieldId("commitment_field")}
                className="select select-bordered select-sm w-full bg-base-200"
                value={draft.commitmentField ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    commitmentField: e.target.value || undefined,
                    op: undefined,
                    value: undefined,
                  }))
                }
              >
                <option value="">Select…</option>
                {activeCommitments.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.displayName}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={fieldId("commitment_op")}>
                Operator
              </label>
              <select
                id={fieldId("commitment_op")}
                className="select select-bordered select-sm w-full bg-base-200"
                value={draft.op ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, op: e.target.value || undefined, value: undefined }))}
                disabled={!draft.commitmentField}
              >
                <option value="">Select…</option>
                {COMPARISON_OPS.map((op) => {
                  const disabled = commitmentIsBoolean && (op === ">=" || op === "<=");
                  return (
                    <option key={op} value={op} disabled={disabled}>
                      {op}
                      {disabled ? " (n/a for boolean)" : ""}
                    </option>
                  );
                })}
              </select>
            </fieldset>
            {draft.commitmentField && draft.op && (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={fieldId("commitment_value")}>
                  Value
                </label>
                {commitmentIsBoolean ? (
                  <select
                    id={fieldId("commitment_value")}
                    className="select select-bordered select-sm w-full bg-base-200"
                    value={draft.value === true ? "true" : draft.value === false ? "false" : ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        value: e.target.value === "true" ? true : e.target.value === "false" ? false : undefined,
                      }))
                    }
                  >
                    <option value="">Select…</option>
                    <option value="true">True</option>
                    <option value="false">False</option>
                  </select>
                ) : (
                  <input
                    id={fieldId("commitment_value")}
                    type="number"
                    step="1"
                    className="input input-bordered input-sm w-full bg-base-200"
                    value={typeof draft.value === "number" ? draft.value : ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        value: e.target.value === "" ? undefined : Number(e.target.value),
                      }))
                    }
                  />
                )}
              </fieldset>
            )}
          </>
        )}

        {draft.source === "add_on" && (
          <>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={fieldId("addon_op")}>
                Operator
              </label>
              <select
                id={fieldId("addon_op")}
                className="select select-bordered select-sm w-full bg-base-200"
                value={draft.op ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    op: e.target.value || undefined,
                    addOnId: undefined,
                    addOnIds: undefined,
                  }))
                }
              >
                <option value="">Select…</option>
                <option value="purchased">purchased</option>
                <option value="not_purchased">not purchased</option>
                <option value="any_purchased">any of (purchased)</option>
              </select>
            </fieldset>
            {draft.op === "any_purchased" ? (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={fieldId("addon_ids")}>
                  Add-ons (multi-select)
                </label>
                <select
                  id={fieldId("addon_ids")}
                  multiple
                  className="select select-bordered min-h-24 w-full bg-base-200"
                  value={draft.addOnIds ?? []}
                  onChange={(e) => {
                    const selected = Array.from(e.target.selectedOptions).map((o) => o.value);
                    setDraft((d) => ({ ...d, addOnIds: selected }));
                  }}
                >
                  {eligibilityAddOns.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName}
                    </option>
                  ))}
                </select>
              </fieldset>
            ) : draft.op ? (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={fieldId("addon_id")}>
                  Add-on
                </label>
                <select
                  id={fieldId("addon_id")}
                  className="select select-bordered select-sm w-full bg-base-200"
                  value={draft.addOnId ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, addOnId: e.target.value || undefined }))}
                >
                  <option value="">Select…</option>
                  {eligibilityAddOns.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName}
                    </option>
                  ))}
                </select>
              </fieldset>
            ) : null}
          </>
        )}

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" type="button" onClick={handleAddRule}>
            Add rule
          </Button>
        </div>
      </div>

      {error && (
        <p className="text-error text-sm" role="alert">
          {error}
        </p>
      )}
      {saveMessage && <p className="text-success text-sm">{saveMessage}</p>}

      <div className="flex items-center gap-2 border-base-300 border-t pt-3">
        <Button variant="primary" size="sm" type="button" onClick={handleSave} disabled={isPending}>
          {isPending ? "Saving…" : "Save rules"}
        </Button>
      </div>
    </div>
  );
}
