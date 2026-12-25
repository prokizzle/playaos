/**
 * Local copy of `@playa-os/portal-infra/axiom/config` (ADR-137). Camp websites consume only public
 * `@playaos/*` contracts, never internal `@playa-os/*` packages, so the Axiom wiring is duplicated here.
 * Keep the two copies in step.
 */
/**
 * Axiom configuration, read from env (ADR-137).
 *
 * The ingest token is server-only: `AXIOM_TOKEN` never carries a `NEXT_PUBLIC_` prefix, so Next never
 * inlines it into a client bundle. Browser logs reach Axiom through each app's `/api/axiom` proxy
 * route, which uses the server token.
 *
 * Missing config is not an error. Local dev, tests and preview deploys run without a token, and the
 * logger turns into a silent no-op there.
 */

export const AXIOM_LOG_LEVELS = ["debug", "info", "warn", "error", "off"] as const;
export type AxiomLogLevel = (typeof AXIOM_LOG_LEVELS)[number];

const DEFAULT_LOG_LEVEL: AxiomLogLevel = "info";

export interface AxiomServerConfig {
  enabled: boolean;
  token?: string;
  dataset?: string;
  /**
   * Axiom edge domain for ingest, e.g. `us-east-1.aws.edge.axiom.co`. Orgs on an edge deployment
   * reject ingest sent to api.axiom.co (HTTP 400), so set `AXIOM_EDGE` for them.
   */
  edge?: string;
  logLevel: AxiomLogLevel;
}

export interface AxiomBrowserConfig {
  enabled: boolean;
  logLevel: AxiomLogLevel;
}

type Env = Record<string, string | undefined>;

function isLogLevel(value: string): value is AxiomLogLevel {
  return (AXIOM_LOG_LEVELS as readonly string[]).includes(value);
}

/** Parse a log level from env. Unknown or missing values fall back to `info` rather than throwing. */
export function parseLogLevel(value: string | undefined): AxiomLogLevel {
  const normalized = value?.trim().toLowerCase();
  return normalized && isLogLevel(normalized) ? normalized : DEFAULT_LOG_LEVEL;
}

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Server config. Enabled only when both `AXIOM_TOKEN` and `AXIOM_DATASET` are set. `AXIOM_EDGE` is
 * optional and routes ingest to the org's edge deployment.
 */
export function readServerConfig(env: Env = process.env): AxiomServerConfig {
  const token = nonBlank(env.AXIOM_TOKEN);
  const dataset = nonBlank(env.AXIOM_DATASET);
  const logLevel = parseLogLevel(env.NEXT_PUBLIC_AXIOM_LOG_LEVEL);
  if (!token || !dataset) return { enabled: false, logLevel };
  const edge = nonBlank(env.AXIOM_EDGE);
  return { enabled: true, token, dataset, logLevel, ...(edge && { edge }) };
}

/**
 * Browser config. Next inlines `NEXT_PUBLIC_*` only for literal `process.env.X` reads, so the defaults
 * below must stay literal property accesses.
 */
export function readBrowserConfig(
  values: { enabled?: string; logLevel?: string } = {
    enabled: process.env.NEXT_PUBLIC_AXIOM_ENABLED,
    logLevel: process.env.NEXT_PUBLIC_AXIOM_LOG_LEVEL,
  },
): AxiomBrowserConfig {
  return { enabled: values.enabled === "true", logLevel: parseLogLevel(values.logLevel) };
}
