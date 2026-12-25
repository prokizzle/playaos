import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";

import type { DbSchema } from "./client";

/** Drizzle transaction type — pass as `tx` to run queries inside an open transaction. */
export type Tx = PgTransaction<PostgresJsQueryResultHKT, DbSchema, ExtractTablesWithRelations<DbSchema>>;
