// Pulled from local Postgres after ADR-107 migration; unrelated pulled definitions omitted.
import { foreignKey, index, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";

import { organizations } from "./organizations";
import { profiles } from "./profiles";
import { notificationLog } from "./push";

export const notificationReads = pgTable(
  "notification_reads",
  {
    orgId: uuid("org_id").notNull(),
    notificationId: uuid("notification_id").notNull(),
    profileId: uuid("profile_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("notification_reads_profile_id_idx").on(table.profileId),
    index("notification_reads_notification_id_idx").on(table.notificationId),
    foreignKey({
      columns: [table.notificationId],
      foreignColumns: [notificationLog.id],
      name: "notification_reads_notification_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "notification_reads_org_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.profileId],
      foreignColumns: [profiles.id],
      name: "notification_reads_profile_id_fkey",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.orgId, table.profileId, table.notificationId], name: "notification_reads_pkey" }),
  ],
);
