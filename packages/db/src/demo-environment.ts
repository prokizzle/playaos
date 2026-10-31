import { and, eq } from "drizzle-orm";

import { dbAdmin } from "./client";
import { demoEnvironmentMarkers } from "./schema/schema";
import { URL } from "node:url";

const PRODUCTION_PROJECT_REF = "exampleprojectrefaaa";

export function configuredSupabaseProjectRef(): string {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required to identify the demo target");

  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid URL");
  }

  const projectRef = hostname.endsWith(".supabase.co") ? hostname.slice(0, -".supabase.co".length) : null;
  if (!projectRef || !/^[a-z0-9-]{1,63}$/.test(projectRef)) {
    throw new Error("Demo fixture tools require a hosted Supabase project URL");
  }
  return projectRef;
}

function configuredDatabaseProjectRef(): string {
  const rawUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!rawUrl) throw new Error("DATABASE_URL or POSTGRES_URL is required to identify the demo database target");

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL or POSTGRES_URL must be a valid URL");
  }

  const directMatch = databaseUrl.hostname.match(/^db\.([a-z0-9-]+)\.supabase\.co$/);
  const poolerMatch = decodeURIComponent(databaseUrl.username).match(/^[^.]+\.([a-z0-9-]+)$/);
  const projectRef = directMatch?.[1] ?? poolerMatch?.[1];
  if (!projectRef)
    throw new Error("Demo fixture tools require a Supabase direct or project-scoped pooler database URL");
  return projectRef;
}

/** Fail closed unless both deployment config and a DB operator marker name the same non-production project. */
export async function assertDemoEnvironment(): Promise<string> {
  const projectRef = configuredSupabaseProjectRef();
  if (configuredDatabaseProjectRef() !== projectRef) {
    throw new Error("The Supabase API URL and database URL must identify the same demo project");
  }
  const explicitlyAllowedRef = process.env.PLAYAOS_DEMO_PROJECT_REF;
  if (!explicitlyAllowedRef || explicitlyAllowedRef !== projectRef) {
    throw new Error("PLAYAOS_DEMO_PROJECT_REF must exactly match the configured Supabase project");
  }
  if (projectRef === PRODUCTION_PROJECT_REF) {
    throw new Error("Demo fixture tools refuse to run against the production Supabase project");
  }

  const [marker] = await dbAdmin
    .select({ projectRef: demoEnvironmentMarkers.projectRef })
    .from(demoEnvironmentMarkers)
    .where(
      and(eq(demoEnvironmentMarkers.projectRef, projectRef), eq(demoEnvironmentMarkers.environmentName, "sales-demo")),
    )
    .limit(1);
  if (!marker) throw new Error(`Supabase project ${projectRef} is not marked as the sales demo environment`);

  return projectRef;
}
