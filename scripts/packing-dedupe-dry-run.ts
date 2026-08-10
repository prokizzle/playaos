/**
 * Reports what the camp-copy dedupe migration would do, per org, without writing.
 *
 * The migration deletes rows in every existing org. That is safe only because the
 * delete branch is triple-guarded, and this script is how those guards are checked
 * against real data before the migration runs.
 *
 * Run: pnpm tsx scripts/packing-dedupe-dry-run.ts
 */
import {
  COMMUNITY_PACKING_LIST,
  dbAdmin,
  memberPackingItems,
  organizations,
  packingListItems,
  packingTemplateItems,
} from "@playa-os/db";
import { eq, inArray } from "drizzle-orm";

import { fileURLToPath } from "node:url";

export type Disposition = "keep" | "delete" | "override";

export interface CampRow {
  name: string;
  notes: string | null;
}

/**
 * `baseNames` maps a base item's exact name to its slug. Matching is exact: the frozen
 * legacy list is a fixed input committed in git, so exact matching is testable and
 * predictable in a way that fuzzy matching would not be.
 */
export function classifyCampRow(row: CampRow, baseNames: Map<string, string>, hasStatus: boolean): Disposition {
  const slug = baseNames.get(row.name);
  if (!slug) return "keep";
  if (hasStatus) return "override";
  if (row.notes !== null && row.notes !== "") return "override";
  return "delete";
}

interface OrgCounts {
  orgId: string;
  orgName: string;
  keep: number;
  delete: number;
  override: number;
}

async function buildBaseNames(): Promise<Map<string, string>> {
  const templateRows = await dbAdmin
    .select({ name: packingTemplateItems.name, slug: packingTemplateItems.slug })
    .from(packingTemplateItems)
    .where(eq(packingTemplateItems.sourceList, "curated"));
  const slugByName = new Map(templateRows.map((row) => [row.name, row.slug]));

  const oldNames = new Set(COMMUNITY_PACKING_LIST.flatMap((category) => category.items.map((item) => item.name)));

  const baseNames = new Map<string, string>();
  for (const name of oldNames) {
    const slug = slugByName.get(name);
    if (slug) baseNames.set(name, slug);
  }
  return baseNames;
}

async function main(): Promise<void> {
  const baseNames = await buildBaseNames();

  const orgs = await dbAdmin.select({ id: organizations.id, name: organizations.name }).from(organizations);
  const rows = await dbAdmin
    .select({
      id: packingListItems.id,
      name: packingListItems.name,
      notes: packingListItems.notes,
      orgId: packingListItems.orgId,
    })
    .from(packingListItems);

  const itemIds = rows.map((row) => row.id);
  const statusItemIds = new Set<string>();
  if (itemIds.length > 0) {
    const statusRows = await dbAdmin
      .selectDistinct({ itemId: memberPackingItems.itemId })
      .from(memberPackingItems)
      .where(inArray(memberPackingItems.itemId, itemIds));
    for (const row of statusRows) statusItemIds.add(row.itemId);
  }

  const countsByOrg = new Map<string, OrgCounts>();
  for (const org of orgs) {
    countsByOrg.set(org.id, { orgId: org.id, orgName: org.name, keep: 0, delete: 0, override: 0 });
  }

  const total = { keep: 0, delete: 0, override: 0 };

  for (const row of rows) {
    const disposition = classifyCampRow({ name: row.name, notes: row.notes }, baseNames, statusItemIds.has(row.id));
    const counts = countsByOrg.get(row.orgId);
    if (counts) counts[disposition]++;
    total[disposition]++;
  }

  process.stdout.write("org_id\torg_name\tkeep\tdelete\toverride\n");
  for (const counts of countsByOrg.values()) {
    if (counts.keep === 0 && counts.delete === 0 && counts.override === 0) continue;
    process.stdout.write(`${counts.orgId}\t${counts.orgName}\t${counts.keep}\t${counts.delete}\t${counts.override}\n`);
  }
  process.stdout.write(`\ntotal\tkeep=${total.keep}\tdelete=${total.delete}\toverride=${total.override}\n`);
  process.stdout.write(`orgs=${orgs.length}\trows=${rows.length}\n`);
}

// Guard so importing this module (e.g. from the test file) doesn't also run the CLI.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
      process.exit(1);
    });
}
