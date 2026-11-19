/**
 * Durable key bindings: one id-map key names rows of one target table for the life of the org's
 * import, not only within one plan (#2512, Copilot overview on 5a9b11937).
 *
 * `assertKeyOwnership` binds each key to one table within a plan. That is not enough across runs: one
 * run could write bike types under a custom key K, keeping each id from a source column that names a
 * manual discount code, and a later run could claim K for discount codes, so a scholarship remapped
 * through K would name that code. So the first write under a key records which table it names, as an
 * id-map row of its own (`source_table` {@link KEY_TABLE_KEY}, `source_uuid` the key, `target_id` the
 * table's {@link tableBindingId}). It is written in the same fenced transaction as the first rows under
 * the key, so an empty table binds nothing and a run that lost its lease binds nothing. The row is
 * never removed, and the id map's (org, source_table, source_uuid) key allows one binding per key.
 *
 * A key's table is, in order:
 * - its binding row, when one exists;
 * - for a default-plan key, the default plan's table for it (`DEFAULT_KEY_TABLES`), and for
 *   `fanout:<table>`, that table. Such a key binds lazily on its next write;
 * - otherwise unknown. An unknown key with id-map rows was written before bindings existed, by a run
 *   whose table no row records, so no plan may use it ({@link keyStateConflicts}).
 *
 * Known legacy keys (prod, read 2026-11-13): `profile_edit_logs` (79 rows), `account_merge_logs` (17)
 * and `application_messages` (1) were written by an importer path that predates the current code;
 * table unknown. None is a target table or a default key, and nothing resolves through them, so they
 * stay unusable.
 *
 * Pure: the validator's client bundle may import it. The writes live in `migration-execute.ts`.
 */

import {
  DEFAULT_KEY_TABLES,
  type KeyConflict,
  keysOf,
  memberKeyOf,
  profilesProducerConflict,
  RESERVED_KEY_PREFIXES,
} from "./migration-key-ownership";
import type { MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { TARGET_TABLE_OBJECTS } from "./migration-target-schema";

/** The id-map key of the binding rows: `source_uuid` a key, `target_id` its table's binding id. */
export const KEY_TABLE_KEY = "migration:key_table";

const FANOUT_PREFIX = "fanout:";
// BigInt() calls, not literals: the platform targets below ES2020.
const MASK_128 = (BigInt(1) << BigInt(128)) - BigInt(1);
const FNV_OFFSET_128 = BigInt("0x6c62272e07bb014262b821756295c58d");
const FNV_PRIME_128 = BigInt("0x0000000001000000000000000000013b");

/**
 * The fixed uuid that stands for `table` in a binding row: FNV-1a (128-bit) of its name, formatted as
 * an RFC 9562 version 8 uuid. Deterministic, so a binding written by one release reads in the next; a
 * test checks every target table gets a distinct id.
 */
export function tableBindingId(table: string): string {
  let hash = FNV_OFFSET_128;
  for (const byte of new TextEncoder().encode(table)) hash = ((hash ^ BigInt(byte)) * FNV_PRIME_128) & MASK_128;
  const hex = hash.toString(16).padStart(32, "0").split("");
  hex[12] = "8";
  hex[16] = ((Number.parseInt(hex[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  const h = hex.join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const targetNames = (): TargetTableName[] => Object.keys(TARGET_TABLE_OBJECTS) as TargetTableName[];
// Built on first use, not at import: hashing every table name is work no caller of the pure helpers needs.
let tableByBindingId: ReadonlyMap<string, TargetTableName> | undefined;

/** The table a binding row's `target_id` names, or null when it names none this release knows. */
export function tableOfBindingId(id: string): TargetTableName | null {
  tableByBindingId ??= new Map(targetNames().map((table) => [tableBindingId(table), table]));
  return tableByBindingId.get(id.toLowerCase()) ?? null;
}

/** Whether the importer writes `key` for itself: it never takes a binding. */
export const isReservedKey = (key: string): boolean => RESERVED_KEY_PREFIXES.some((p) => key.startsWith(p));

/** The table `key` names without a binding row: the default plan's, or a fan-out's own. */
export function knownKeyTable(key: string): TargetTableName | undefined {
  const owner = DEFAULT_KEY_TABLES.get(key);
  if (owner) return owner;
  if (!key.startsWith(FANOUT_PREFIX)) return undefined;
  const table = key.slice(FANOUT_PREFIX.length);
  return (targetNames() as string[]).includes(table) ? (table as TargetTableName) : undefined;
}

/** Each bound key's table, or null for a binding naming no table this release knows. */
export type KeyBindings = ReadonlyMap<string, TargetTableName | null>;

/** The bindings in the id-map lookup of {@link KEY_TABLE_KEY} (key → binding id). */
export function decodeBindings(lookup: ReadonlyMap<string, string>): KeyBindings {
  return new Map([...lookup].map(([key, id]) => [key, tableOfBindingId(id)]));
}

/** The table `key` names: its binding, else its known table; undefined when unknown. */
export function boundTableOf(key: string, bindings: KeyBindings): TargetTableName | null | undefined {
  return bindings.has(key) ? bindings.get(key) : knownKeyTable(key);
}

/** What the org's id map says about the keys a plan writes. */
export interface KeyState {
  bindings: KeyBindings;
  /** Keys of the plan with no binding and no known table that already hold id-map rows. */
  unboundWithRows: ReadonlySet<string>;
}

/** The keys an enabled mapping of `plan` writes, each with its table (reserved keys left out). */
function planKeys(plan: MappingPlan): [string, TargetTableName][] {
  return plan.tables
    .filter((t: TableMapping) => t.enabled)
    .flatMap(keysOf)
    .filter(([key]) => !isReservedKey(key));
}

/** Read the org's bindings, and which of the plan's unknown keys already hold rows. */
export async function loadKeyState(
  plan: MappingPlan,
  loadLookup: (key: string) => Promise<ReadonlyMap<string, string>>,
): Promise<KeyState> {
  const bindings = decodeBindings(await loadLookup(KEY_TABLE_KEY));
  const unknown = [...new Set(planKeys(plan).map(([key]) => key))].filter(
    (key) => boundTableOf(key, bindings) === undefined,
  );
  const withRows = await Promise.all(unknown.map(async (key) => ((await loadLookup(key)).size > 0 ? key : null)));
  return { bindings, unboundWithRows: new Set(withRows.filter((k): k is string => k !== null)) };
}

/** Every key `plan` writes against what earlier imports bound (`assertKeyOwnership` covers the plan itself). */
export function keyStateConflicts(plan: MappingPlan, state: KeyState): KeyConflict[] {
  const conflicts: KeyConflict[] = [];
  const seen = new Set<string>();
  for (const [key, table] of planKeys(plan)) {
    if (seen.has(`${key}\u0000${table}`)) continue;
    seen.add(`${key}\u0000${table}`);
    const bound = boundTableOf(key, state.bindings);
    if (bound === null)
      conflicts.push({
        key,
        table,
        message: `id map key "${key}" is bound to a table this release does not know; use another key`,
      });
    else if (bound !== undefined && bound !== table)
      conflicts.push({
        key,
        table,
        message: `id map key "${key}" names ${bound} rows from an earlier import, so ${table} may not use it; use another key`,
      });
    else if (bound === undefined && state.unboundWithRows.has(key))
      conflicts.push({
        key,
        table,
        message: `id map key "${key}" holds rows from an import before key binding, and its table is unknown; use another key`,
      });
  }
  return conflicts;
}

/** Refuse `plan` before anything is written when it uses a key an earlier import bound elsewhere. */
export async function assertKeyBindings(
  plan: MappingPlan,
  loadLookup: (key: string) => Promise<ReadonlyMap<string, string>>,
): Promise<void> {
  const conflicts = keyStateConflicts(plan, await loadKeyState(plan, loadLookup));
  if (conflicts.length === 0) return;
  const lines = conflicts.map((c) => `${c.table}: ${c.message}`).join("; ");
  throw new RunPrerequisiteError("key_conflict", `${lines}. Nothing was imported. Fix the mapping and run again.`);
}

const refuse = (lines: string): never => {
  throw new RunPrerequisiteError("key_conflict", `${lines}. Nothing was imported. Fix the mapping and run again.`);
};

/**
 * The id-map key the run resolves members through, given the org's `bindings` (#2512). A key whose
 * entries name another table's rows would hand children ids that producer chose, so the key must name
 * profiles:
 * - the plan's enabled profiles mapping's key: bound to profiles, or unbound (it binds on its first
 *   write; `keyStateConflicts` refuses an unbound one that already holds rows);
 * - a disabled profiles mapping's key: bound to profiles, by a binding row or as a default key.
 *   Anything else is refused while an enabled mapping resolves members: nothing this run writes would
 *   bind it. A plan nothing of which resolves members reads no key;
 * - with no profiles mapping, the default key, while it names profiles; otherwise no member resolves.
 * Throws `key_conflict` for two profiles mappings, or a profiles mapping's key that names another table.
 */
export function memberKeyFor(plan: MappingPlan, bindings: KeyBindings): string | undefined {
  const producerConflict = profilesProducerConflict(plan);
  if (producerConflict) refuse(`${producerConflict.table}: ${producerConflict.message}`);
  const key = memberKeyOf(plan);
  if (key === undefined) return undefined;
  const bound = boundTableOf(key, bindings);
  if (bound === "profiles") return key;
  const producer = plan.tables.find((t) => t.targetTable === "profiles");
  if (!producer) return undefined;
  if (producer.enabled && bound === undefined) return key;
  if (!producer.enabled && !resolvesMembers(plan)) return undefined;
  const names =
    bound === undefined
      ? "no import's profiles"
      : bound === null
        ? "a table this release does not know"
        : `${bound} rows`;
  const state = producer.enabled ? "on" : "off";
  return refuse(
    `profiles: the profiles mapping is ${state}, so members resolve through id map key "${key}", which names ${names}; use the key the profiles import wrote`,
  );
}

/** Whether an enabled mapping of `plan` resolves a member remap. */
const resolvesMembers = (plan: MappingPlan): boolean =>
  plan.tables.some((t) => t.enabled && t.fkRemaps.some((fk) => fk.resolveVia === "member_id_to_profile_id"));

/** {@link memberKeyFor} against the org's binding rows. */
export async function resolveMemberKey(
  plan: MappingPlan,
  loadLookup: (key: string) => Promise<ReadonlyMap<string, string>>,
): Promise<string | undefined> {
  return memberKeyFor(plan, decodeBindings(await loadLookup(KEY_TABLE_KEY)));
}
