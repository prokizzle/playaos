"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { Button, Card, Checkbox, Field, Input, Select } from "@playaos/ui-kit";

import type { MappingPlan, TableMapping, UnmappedSourcePolicy } from "@/lib/migration-mapping-types";
import { type ValidationIssue, validateMappingPlan } from "@/lib/migration-mapping-validator";
import type { GetSourceSchemaAction } from "@/lib/migration-types";
import { WAFW_DEFAULT_PLAN } from "@/lib/wafw-default-mapping";

import { isRedirectError } from "./redirect-error";
import { useMigrationWizard } from "./wizard-context";

interface MapFieldsPanelProps {
  /** The full-schema read with `orgId` already bound (see {@link GetSourceSchemaAction}). */
  schemaAction: GetSourceSchemaAction;
}

const POLICY_LABELS: Record<UnmappedSourcePolicy, string> = {
  drop: "Drop extra columns",
  warn: "Warn on extra columns",
  fail: "Block on extra columns",
};

/** Repeated source-specific issues can share target, column, and message. */
function keyedIssues(issues: ValidationIssue[]) {
  const occurrences = new Map<string, number>();
  return issues.map((issue) => {
    const identity = `${issue.table}.${issue.column}.${issue.message}`;
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return { issue, key: `${identity}.${occurrence}` };
  });
}

/**
 * The source camp year a year-less table needs from the operator, or null when the table needs none:
 * pending payer requests carry it as a `year` constant, the base-dues provider selection as `campYear`.
 */
function campYearOf(t: TableMapping): string | null {
  if (t.rowTransform === "wafw_base_dues_provider") return t.campYear === undefined ? "" : String(t.campYear);
  if (t.rowTransform === "wafw_shelter_payer_request") {
    const year = t.columns.find((c) => c.kind === "constant" && c.targetColumn === "year");
    return year?.kind === "constant" ? year.value : "";
  }
  return null;
}

/** The table change that records an operator-entered source camp year (see {@link campYearOf}). */
function withCampYear(t: TableMapping, raw: string): Partial<TableMapping> {
  const value = raw.trim();
  if (t.rowTransform === "wafw_base_dues_provider")
    return { campYear: /^\d{4}$/.test(value) ? Number(value) : undefined };
  const columns = t.columns.filter((c) => !(c.kind === "constant" && c.targetColumn === "year"));
  return { columns: value ? [...columns, { kind: "constant", targetColumn: "year", value }] : columns };
}

/**
 * The map-fields step. On entry it reads the full source schema (PLA-830), seeds the default
 * WAFW→PlayaOS plan (PLA-831), and validates it (PLA-834). The operator can disable tables or
 * change each table's unmapped-column policy, and must enter the source camp year for the year-less
 * tables (pending payer requests, the base-dues Givebutter selection); the wizard blocks "Continue"
 * while errors remain.
 *
 * This is the only module that imports the validator (and its `@playa-os/db/schema` dependency).
 * Validation is computed once here and stored on the wizard so the shell can gate without re-running
 * it or pulling the schema into the always-loaded wizard bundle.
 */
export function MapFieldsPanel({ schemaAction }: MapFieldsPanelProps) {
  const { connection, sourceSchemas, mappingPlan, validation, setSourceSchemas, setMappingPlan, setValidation } =
    useMigrationWizard();
  const [error, setError] = useState<string | null>(null);
  // Raw camp-year text per table, so a partially typed year isn't wiped by the parsed plan value.
  const [yearDrafts, setYearDrafts] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  // Monotonic read token: each read claims an id, and only the latest id may write state. This
  // discards an out-of-order response (a newer connection or a retry superseded an in-flight read)
  // instead of letting it overwrite the current source's schema.
  const readIdRef = useRef(0);

  const loadSchema = useCallback(() => {
    if (!connection) return;
    const readId = ++readIdRef.current;
    setError(null);
    startTransition(async () => {
      try {
        const result = await schemaAction(connection.sessionHandle);
        if (readId !== readIdRef.current) return;
        if (result.ok) {
          setSourceSchemas(result.tables);
          setYearDrafts({});
          setMappingPlan(WAFW_DEFAULT_PLAN);
          setValidation(validateMappingPlan(WAFW_DEFAULT_PLAN, result.tables));
        } else {
          setError(result.error);
        }
      } catch (err) {
        // Let Next's redirect (e.g. requirePlatformUser → /login) propagate; only a real failure
        // becomes an inline error.
        if (isRedirectError(err)) throw err;
        if (readId === readIdRef.current)
          setError("Could not read the source schema. Reconnect the source and try again.");
      }
    });
  }, [connection, schemaAction, setSourceSchemas, setMappingPlan, setValidation]);

  // Read on entry, and again whenever the schema is cleared (a new connection resets it).
  useEffect(() => {
    if (connection && !sourceSchemas) loadSchema();
  }, [connection, sourceSchemas, loadSchema]);

  function updateTable(mapping: TableMapping, change: Partial<TableMapping>) {
    if (!mappingPlan || !sourceSchemas) return;
    const next: MappingPlan = {
      ...mappingPlan,
      tables: mappingPlan.tables.map((t) =>
        t.sourceTable === mapping.sourceTable && t.targetTable === mapping.targetTable ? { ...t, ...change } : t,
      ),
    };
    setMappingPlan(next);
    setValidation(validateMappingPlan(next, sourceSchemas));
  }

  if (error) {
    return (
      <Card title="Map fields" className="shadow-sm">
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
        <Button type="button" variant="ghost" className="mt-3" onClick={loadSchema}>
          Try again
        </Button>
      </Card>
    );
  }

  // Wait for `validation` too — it's set atomically with the plan, so a null here means "not yet
  // computed", not "no errors"; rendering the body early would flash a misleading ready state.
  if (pending || !mappingPlan || !sourceSchemas || !validation) {
    return (
      <Card title="Map fields" className="shadow-sm">
        <p className="text-base-content/60 text-sm">Reading the source schema…</p>
      </Card>
    );
  }

  const { errors, warnings } = validation;

  return (
    <Card title="Map fields" className="shadow-sm">
      <p className="text-base-content/70">
        Seeded the default WAFW → PlayaOS mapping. Review each table, then continue once there are no blocking errors.
      </p>

      {errors.length > 0 ? (
        <ul role="alert" className="mt-3 space-y-1 text-error text-sm">
          {keyedIssues(errors).map(({ issue: e, key }) => (
            <li key={key}>
              <span className="font-mono">{e.table}</span>: {e.message}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-success">No blocking errors — ready to continue.</p>
      )}

      {warnings.length > 0 ? (
        <details className="mt-2 text-sm text-warning">
          <summary>
            {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-1 space-y-1">
            {keyedIssues(warnings).map(({ issue: w, key }) => (
              <li key={key}>
                <span className="font-mono">{w.table}</span>: {w.message}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <ul className="mt-4 space-y-2">
        {mappingPlan.tables.map((t) => {
          const campYear = campYearOf(t);
          const mappingId = `${t.sourceTable}->${t.targetTable}`;
          const yearId = `camp-year-${mappingId}`;
          return (
            <li
              key={mappingId}
              className="flex flex-wrap items-center justify-between gap-3 rounded border border-base-300 p-3"
            >
              <Checkbox
                checked={t.enabled}
                onChange={(e) => updateTable(t, { enabled: e.target.checked })}
                label={
                  <span className="font-mono text-sm">
                    {t.sourceTable} → {t.targetTable}
                  </span>
                }
              />
              {campYear !== null ? (
                <Field htmlFor={yearId} label={`Source camp year (${t.targetTable})`}>
                  <Input
                    id={yearId}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="e.g. 2026"
                    className="w-32"
                    value={yearDrafts[mappingId] ?? campYear}
                    disabled={!t.enabled}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setYearDrafts((prev) => ({ ...prev, [mappingId]: raw }));
                      updateTable(t, withCampYear(t, raw));
                    }}
                  />
                </Field>
              ) : null}
              <Select
                aria-label={`Unmapped-column policy for ${t.sourceTable} → ${t.targetTable}`}
                value={t.unmappedSourcePolicy ?? mappingPlan.unmappedSourcePolicy}
                onChange={(e) => updateTable(t, { unmappedSourcePolicy: e.target.value as UnmappedSourcePolicy })}
                disabled={!t.enabled}
                className="w-56"
              >
                {(Object.keys(POLICY_LABELS) as UnmappedSourcePolicy[]).map((p) => (
                  <option key={p} value={p}>
                    {POLICY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
