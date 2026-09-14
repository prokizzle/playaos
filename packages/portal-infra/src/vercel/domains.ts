/**
 * Vercel Domains API client (ADR-090 / PLA-1221).
 *
 * Attaches camp custom domains to a Vercel project so CNAME → cname.vercel-dns.com
 * can provision TLS. Verification status is the trust gate for auth redirects.
 */

export const VERCEL_CNAME_TARGET = "cname.vercel-dns.com";

export interface VercelDomainConfig {
  name: string;
  verified: boolean;
  verification?: Array<{ type: string; domain: string; value: string; reason: string }>;
}

export interface VercelDomainsConfig {
  token: string;
  teamId?: string;
  /** Project that serves `{customDomain}` (portal). */
  portalProjectId: string;
  /** Project that serves `{authCustomDomain}` when set; falls back to portal. */
  authProjectId?: string;
}

export class VercelDomainsError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = "VercelDomainsError";
  }
}

export function readVercelDomainsConfig(env: NodeJS.ProcessEnv = process.env): VercelDomainsConfig | null {
  const token = env.VERCEL_TOKEN?.trim() || env.VERCEL_API_TOKEN?.trim();
  const portalProjectId = env.VERCEL_PORTAL_PROJECT_ID?.trim();
  if (!token || !portalProjectId) return null;
  return {
    token,
    teamId: env.VERCEL_TEAM_ID?.trim() || undefined,
    portalProjectId,
    authProjectId: env.VERCEL_AUTH_PROJECT_ID?.trim() || undefined,
  };
}

function projectForKind(config: VercelDomainsConfig, kind: "portal" | "auth"): string {
  if (kind === "auth" && config.authProjectId) return config.authProjectId;
  return config.portalProjectId;
}

function apiUrl(path: string, teamId?: string): string {
  const url = new URL(`https://api.vercel.com${path}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url.toString();
}

async function vercelFetch(config: VercelDomainsConfig, path: string, init?: RequestInit): Promise<Response> {
  return fetch(apiUrl(path, config.teamId), {
    ...init,
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

/** Normalize a user-entered hostname: lowercase, strip scheme/path/port/trailing dot. */
export function normalizeHostname(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    const withScheme = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    if (url.username || url.password) return null;
    const host = url.hostname.replace(/\.$/, "");
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) {
      return null;
    }
    return host;
  } catch {
    return null;
  }
}

export async function addProjectDomain(
  config: VercelDomainsConfig,
  domain: string,
  kind: "portal" | "auth" = "portal",
): Promise<VercelDomainConfig> {
  const projectId = projectForKind(config, kind);
  const res = await vercelFetch(config, `/v10/projects/${encodeURIComponent(projectId)}/domains`, {
    method: "POST",
    body: JSON.stringify({ name: domain }),
  });
  // 409 = already attached — treat as success and re-fetch.
  if (res.status === 409) {
    return getProjectDomain(config, domain, kind);
  }
  const text = await res.text();
  if (!res.ok) {
    throw new VercelDomainsError(`Failed to add domain ${domain} to Vercel`, res.status, text);
  }
  return JSON.parse(text) as VercelDomainConfig;
}

export async function getProjectDomain(
  config: VercelDomainsConfig,
  domain: string,
  kind: "portal" | "auth" = "portal",
): Promise<VercelDomainConfig> {
  const projectId = projectForKind(config, kind);
  const res = await vercelFetch(
    config,
    `/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}`,
  );
  const text = await res.text();
  if (!res.ok) {
    throw new VercelDomainsError(`Failed to read domain ${domain} from Vercel`, res.status, text);
  }
  return JSON.parse(text) as VercelDomainConfig;
}

export async function removeProjectDomain(
  config: VercelDomainsConfig,
  domain: string,
  kind: "portal" | "auth" = "portal",
): Promise<void> {
  const projectId = projectForKind(config, kind);
  const res = await vercelFetch(
    config,
    `/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}`,
    { method: "DELETE" },
  );
  // 404 = already gone.
  if (res.status === 404) return;
  if (!res.ok) {
    const text = await res.text();
    throw new VercelDomainsError(`Failed to remove domain ${domain} from Vercel`, res.status, text);
  }
}

/** DNS instruction payload for the settings UI. */
export interface DnsInstructions {
  /** Present for likely subdomains (3+ labels). Imperfect for some ccTLD apexes without PSL. */
  cname: { type: "CNAME"; name: string; value: string } | null;
  /** Shown when we should not recommend CNAME @ (apex / short hostnames). */
  apexHint: string | null;
  /** Prefer these when Vercel returned verification records for the domain. */
  vercelRecords: Array<{ type: string; domain: string; value: string }> | null;
}

export function dnsInstructions(domain: string, verification?: VercelDomainConfig["verification"]): DnsInstructions {
  const vercelRecords =
    verification && verification.length > 0
      ? verification.map((v) => ({ type: v.type, domain: v.domain, value: v.value }))
      : null;
  if (vercelRecords) {
    return { cname: null, apexHint: null, vercelRecords };
  }
  const labels = domain.split(".");
  // Heuristic only — 2-label hosts are treated as apex. Multi-part ccTLD apexes
  // (example.co.uk) may look like subdomains; prefer Vercel verification when available.
  if (labels.length >= 3) {
    return {
      cname: {
        type: "CNAME",
        // Relative host in the registrable zone (e.g. auth.camp for auth.camp.example.com).
        name: labels.slice(0, -2).join("."),
        value: VERCEL_CNAME_TARGET,
      },
      apexHint: null,
      vercelRecords: null,
    };
  }
  return {
    cname: null,
    apexHint:
      "Apex domain: configure the A/ALIAS records from the Vercel domain dashboard (often A → 76.76.21.21). Do not use CNAME @ — most registrars reject it.",
    vercelRecords: null,
  };
}
