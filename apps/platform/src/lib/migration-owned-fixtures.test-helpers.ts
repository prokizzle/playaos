/**
 * Test fixtures for plans that name a parent by its target id (#2512). A plan may write a reference to
 * an imported parent only through that parent's id map (`assertOwnedReferences`), so a fixture that
 * used to copy a target id raw now remaps it with {@link remapOwned}, and {@link withIdentityParents}
 * gives the run an id map holding each such id as itself: the same value reaches the writer as before.
 *
 * These rewrite a test's plan behind its back. Use them only where the owned-reference rule is not the
 * subject: today the runner-participation, runner-year-tables and year-parity tests. Never in the
 * owned-references, validator or pending-agreement tests, nor the real-Postgres refusal cases.
 */
import type { FkRemap, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import type { RunnerPorts } from "./migration-runner";
import { ownedReferenceColumns } from "./migration-target-schema";

/** The remaps {@link remapOwned} built: the only ones {@link withIdentityParents} resolves as identity. */
const fixtureRemaps = new WeakSet<FkRemap>();

/** The id-map key the default plan imports `parent` under. */
export const keyOfParent = (parent: TargetTableName): string =>
  parent === "discount_codes" ? "scholarships:discount_codes" : parent;

/**
 * `mapping` with every copy onto a reference to an imported parent turned into a `table_id` remap through
 * the parent's key. An unresolved value becomes NULL, as the raw copy of a NULL did.
 */
export function remapOwned(mapping: TableMapping): TableMapping {
  const owned = ownedReferenceColumns(mapping.targetTable);
  const remaps: FkRemap[] = [];
  const columns = mapping.columns.filter((c) => {
    const parent = c.kind === "copy" || c.kind === "rename" ? owned.get(c.targetColumn) : undefined;
    if (!parent || (c.kind !== "copy" && c.kind !== "rename")) return true;
    const remap: FkRemap = {
      sourceColumn: c.sourceColumn,
      targetColumn: c.targetColumn,
      resolveVia: "table_id",
      mapKey: keyOfParent(parent),
      onUnresolved: "set_null",
    };
    fixtureRemaps.add(remap);
    remaps.push(remap);
    return false;
  });
  // A fan-out cannot remap: its copies onto such a column are dropped, as a plan must now drop them.
  const fanouts = mapping.fanouts?.map((f) => {
    const fanOwned = ownedReferenceColumns(f.targetTable);
    return {
      ...f,
      columns: f.columns.filter((c) => c.kind === "drop" || c.kind === "split" || !fanOwned.has(c.targetColumn)),
    };
  });
  return {
    ...mapping,
    columns,
    fkRemaps: [...remaps, ...mapping.fkRemaps],
    ...(fanouts ? { fanouts } : {}),
  };
}

/** `plan` with {@link remapOwned} applied to every table. */
export const remapOwnedPlan = (plan: MappingPlan): MappingPlan => ({ ...plan, tables: plan.tables.map(remapOwned) });

/**
 * A lookup that resolves every id it does not hold to itself. `has` stays exact, so a table's own
 * "already imported" check (`alreadyImported.has`) is unaffected.
 */
class IdentityLookup extends Map<string, string> {
  override get(key: string): string | undefined {
    return super.get(key) ?? key;
  }
}

/**
 * `ports` whose id map, for a key a {@link remapOwned} remap of `plan` resolves through, also resolves
 * every id it does not hold to itself, as the raw copy it replaces passed the value through. The ports'
 * own entries win.
 */
export function withIdentityParents(plan: MappingPlan, ports: RunnerPorts): RunnerPorts {
  const identity = new Set(
    plan.tables.flatMap((t) => t.fkRemaps.filter((fk) => fixtureRemaps.has(fk)).map((fk) => fk.mapKey)),
  );
  return {
    ...ports,
    loadLookup: async (key) => {
      const own = await ports.loadLookup(key);
      return identity.has(key) ? new IdentityLookup(own) : own;
    },
  };
}
