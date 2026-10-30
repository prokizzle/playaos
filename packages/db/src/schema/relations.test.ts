import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it } from "vitest";

import * as relations from "./relations";
import * as tables from "./schema";

const schema = { ...tables, ...relations };

describe("Drizzle relational schema", () => {
  it.each(["taskComments", "legacyTaskComments"] as const)("resolves the %s relation", async (relation) => {
    const statements: string[] = [];
    const db = drizzle(
      async (statement) => {
        statements.push(statement);
        return { rows: [] };
      },
      { schema },
    );

    await db.query.tasks.findMany({ with: { [relation]: true } });

    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('"task_comments"');
  });
});
