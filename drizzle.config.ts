import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/drizzle/schema/schema.ts",
  out: "./src/lib/drizzle/schema",
  schemaFilter: ["public"],
  dbCredentials: {
    url: process.env.NEON_DATABASE_URL || process.env.DATABASE_URL || "",
  },
});
