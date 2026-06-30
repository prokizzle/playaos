import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL or POSTGRES_URL must be set");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./packages/db/src/schema/schema.ts",
  out: "./packages/db/src/schema",
  schemaFilter: ["public"],
  dbCredentials: {
    url: connectionString,
  },
});
