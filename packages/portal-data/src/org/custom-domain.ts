import "server-only";

import {
  checkPlanLimit,
  dbAdmin,
  getVerifiedCustomDomainForSlug,
  listVerifiedCustomDomainOrigins,
  organizations,
} from "@playa-os/db";
import {
  addProjectDomain,
  type DnsInstructions,
  dnsInstructions,
  getProjectDomain,
  normalizeHostname,
  readVercelDomainsConfig,
  removeProjectDomain,
  type VercelDomainConfig,
  type VercelDomainsConfig,
  VercelDomainsError,
} from "@playa-os/portal-infra/vercel/domains";
import { and, eq, sql } from "drizzle-orm";

import { getValidExternalRedirectUrl } from "../contracts/login-redirect";

export { getVerifiedCustomDomainForSlug, listVerifiedCustomDomainOrigins };

/**
 * Validate an `auth_redirect` cookie against static/env origins plus DB-verified
 * custom domains (ADR-090). Call this from absolute post-login redirect paths —
 * not from cookie session bounce to `{slug}.{BASE_DOMAIN}`.
 */
export async function getValidExternalRedirectUrlWithVerifiedDomains(
  cookieHeader: string | null,
): Promise<string | null> {
  const extras = await listVerifiedCustomDomainOrigins();
  return getValidExternalRedirectUrl(cookieHeader, extras);
}

export interface OrgCustomDomainState {
  customDomain: string | null;
  authCustomDomain: string | null;
  customDomainVerifiedAt: string | null;
  authCustomDomainVerifiedAt: string | null;
  dns: DnsInstructions | null;
  authDns: DnsInstructions | null;
  vercelConfigured: boolean;
}

export interface SaveOrgCustomDomainResult {
  state: OrgCustomDomainState;
  /** Soft warning when Vercel attach was skipped or failed (domain still saved). */
  warning?: string;
}

function emptyState(vercelConfigured: boolean): OrgCustomDomainState {
  return {
    customDomain: null,
    authCustomDomain: null,
    customDomainVerifiedAt: null,
    authCustomDomainVerifiedAt: null,
    dns: null,
    authDns: null,
    vercelConfigured,
  };
}

function toState(
  row: {
    customDomain: string | null;
    authCustomDomain: string | null;
    customDomainVerifiedAt: string | null;
    authCustomDomainVerifiedAt: string | null;
  },
  vercelConfigured: boolean,
  verification?: {
    custom?: VercelDomainConfig["verification"];
    auth?: VercelDomainConfig["verification"];
  },
): OrgCustomDomainState {
  return {
    ...row,
    dns: row.customDomain ? dnsInstructions(row.customDomain, verification?.custom) : null,
    authDns: row.authCustomDomain ? dnsInstructions(row.authCustomDomain, verification?.auth) : null,
    vercelConfigured,
  };
}

async function loadRow(orgId: string) {
  return dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: {
      customDomain: true,
      authCustomDomain: true,
      customDomainVerifiedAt: true,
      authCustomDomainVerifiedAt: true,
    },
  });
}

export async function getOrgCustomDomainState(orgId: string): Promise<OrgCustomDomainState> {
  const config = readVercelDomainsConfig();
  const row = await loadRow(orgId);
  if (!row) return emptyState(Boolean(config));
  return toState(row, Boolean(config));
}

async function bestEffortRemove(
  config: VercelDomainsConfig,
  domain: string | null,
  kind: "portal" | "auth",
): Promise<string | undefined> {
  if (!domain) return undefined;
  try {
    await removeProjectDomain(config, domain, kind);
    return undefined;
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: ops visibility for Vercel detach failures
    console.error("[custom-domain][vercel-remove]", { domain, kind, err });
    return `Could not detach ${domain} from Vercel; it may still serve traffic until removed in the Vercel dashboard.`;
  }
}

async function attachAndMaybeVerify(
  config: VercelDomainsConfig,
  domain: string,
  kind: "portal" | "auth",
): Promise<{ verifiedAt: string | null; warning?: string; verification?: VercelDomainConfig["verification"] }> {
  try {
    const added = await addProjectDomain(config, domain, kind);
    if (added.verified) {
      return { verifiedAt: new Date().toISOString(), verification: added.verification };
    }
    const current = await getProjectDomain(config, domain, kind);
    return {
      verifiedAt: current.verified ? new Date().toISOString() : null,
      verification: current.verification,
    };
  } catch (err) {
    const message =
      err instanceof VercelDomainsError
        ? `Vercel could not attach ${domain}: ${err.message}`
        : `Vercel could not attach ${domain}`;
    // biome-ignore lint/suspicious/noConsole: ops visibility
    console.error("[custom-domain][vercel-add]", { domain, kind, err });
    return { verifiedAt: null, warning: message };
  }
}

/**
 * Save custom domains, attach to Vercel when configured, and clear verification
 * until Vercel confirms DNS. Setting a domain requires the plan customDomain gate.
 */
export async function saveOrgCustomDomain(
  orgId: string,
  input: { customDomain: string | null; authCustomDomain: string | null },
): Promise<SaveOrgCustomDomainResult> {
  const customDomain = input.customDomain ? normalizeHostname(input.customDomain) : null;
  const authCustomDomain = input.authCustomDomain ? normalizeHostname(input.authCustomDomain) : null;
  if (input.customDomain && !customDomain) {
    throw new Error("Must be a valid domain (e.g. camp.example.com)");
  }
  if (input.authCustomDomain && !authCustomDomain) {
    throw new Error("Must be a valid auth domain (e.g. auth.camp.example.com)");
  }
  if (customDomain || authCustomDomain) {
    await checkPlanLimit(orgId, "customDomain");
  }

  const previous = await loadRow(orgId);
  const config = readVercelDomainsConfig();
  const warnings: string[] = [];

  if (!config && (customDomain || authCustomDomain)) {
    warnings.push(
      "Domain saved, but Vercel is not configured on this environment (VERCEL_TOKEN + VERCEL_PORTAL_PROJECT_ID). DNS attach and verification are skipped.",
    );
  }

  let customVerifiedAt: string | null = null;
  let authVerifiedAt: string | null = null;
  let customVerification: VercelDomainConfig["verification"];
  let authVerification: VercelDomainConfig["verification"];

  if (config) {
    if (previous?.customDomain && previous.customDomain !== customDomain) {
      const warn = await bestEffortRemove(config, previous.customDomain, "portal");
      if (warn) warnings.push(warn);
    }
    if (previous?.authCustomDomain && previous.authCustomDomain !== authCustomDomain) {
      const warn = await bestEffortRemove(config, previous.authCustomDomain, "auth");
      if (warn) warnings.push(warn);
    }

    if (customDomain) {
      if (previous?.customDomain === customDomain && previous.customDomainVerifiedAt) {
        customVerifiedAt = previous.customDomainVerifiedAt;
      } else {
        const result = await attachAndMaybeVerify(config, customDomain, "portal");
        customVerifiedAt = result.verifiedAt;
        customVerification = result.verification;
        if (result.warning) warnings.push(result.warning);
      }
    }

    if (authCustomDomain) {
      if (previous?.authCustomDomain === authCustomDomain && previous.authCustomDomainVerifiedAt) {
        authVerifiedAt = previous.authCustomDomainVerifiedAt;
      } else {
        const result = await attachAndMaybeVerify(config, authCustomDomain, "auth");
        authVerifiedAt = result.verifiedAt;
        authVerification = result.verification;
        if (result.warning) warnings.push(result.warning);
      }
    }
  }

  await dbAdmin
    .update(organizations)
    .set({
      customDomain,
      authCustomDomain,
      customDomainVerifiedAt: customDomain ? customVerifiedAt : null,
      authCustomDomainVerifiedAt: authCustomDomain ? authVerifiedAt : null,
      updatedAt: sql`now()`,
    })
    .where(eq(organizations.id, orgId));

  const row = await loadRow(orgId);
  if (!row) return { state: emptyState(Boolean(config)), warning: warnings.join(" ") || undefined };
  return {
    state: toState(row, Boolean(config), { custom: customVerification, auth: authVerification }),
    warning: warnings.length ? warnings.join(" ") : undefined,
  };
}

/**
 * Poll Vercel and persist verification timestamps when DNS/SSL is ready.
 * Fail closed: if Vercel cannot confirm the current domain, clear the timestamp
 * so a detached/lost host cannot remain on the redirect allowlist (ADR-090).
 */
export async function refreshOrgCustomDomainVerification(orgId: string): Promise<OrgCustomDomainState> {
  const config = readVercelDomainsConfig();
  const row = await loadRow(orgId);
  if (!row) return emptyState(Boolean(config));
  if (!config) {
    // Cannot confirm with Vercel — fail closed so stale timestamps leave the allowlist.
    if (row.customDomainVerifiedAt || row.authCustomDomainVerifiedAt) {
      await dbAdmin
        .update(organizations)
        .set({
          customDomainVerifiedAt: null,
          authCustomDomainVerifiedAt: null,
          updatedAt: sql`now()`,
        })
        .where(eq(organizations.id, orgId));
      return toState({ ...row, customDomainVerifiedAt: null, authCustomDomainVerifiedAt: null }, false);
    }
    return toState(row, false);
  }

  let customVerifiedAt: string | null = null;
  let authVerifiedAt: string | null = null;
  let customVerification: VercelDomainConfig["verification"];
  let authVerification: VercelDomainConfig["verification"];

  if (row.customDomain) {
    try {
      const current = await getProjectDomain(config, row.customDomain, "portal");
      customVerifiedAt = current.verified ? (row.customDomainVerifiedAt ?? new Date().toISOString()) : null;
      customVerification = current.verification;
    } catch (err) {
      customVerifiedAt = null;
      // biome-ignore lint/suspicious/noConsole: ops visibility
      console.error("[custom-domain][vercel-refresh]", { domain: row.customDomain, err });
    }
  }

  if (row.authCustomDomain) {
    try {
      const current = await getProjectDomain(config, row.authCustomDomain, "auth");
      authVerifiedAt = current.verified ? (row.authCustomDomainVerifiedAt ?? new Date().toISOString()) : null;
      authVerification = current.verification;
    } catch (err) {
      authVerifiedAt = null;
      // biome-ignore lint/suspicious/noConsole: ops visibility
      console.error("[custom-domain][vercel-refresh]", { domain: row.authCustomDomain, err });
    }
  }

  // Optimistic domain-value guard: only write if the domains we checked are still current.
  const updated = await dbAdmin
    .update(organizations)
    .set({
      customDomainVerifiedAt: customVerifiedAt,
      authCustomDomainVerifiedAt: authVerifiedAt,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(organizations.id, orgId),
        row.customDomain == null
          ? sql`${organizations.customDomain} is null`
          : eq(organizations.customDomain, row.customDomain),
        row.authCustomDomain == null
          ? sql`${organizations.authCustomDomain} is null`
          : eq(organizations.authCustomDomain, row.authCustomDomain),
      ),
    )
    .returning({
      customDomain: organizations.customDomain,
      authCustomDomain: organizations.authCustomDomain,
      customDomainVerifiedAt: organizations.customDomainVerifiedAt,
      authCustomDomainVerifiedAt: organizations.authCustomDomainVerifiedAt,
    });

  if (updated.length === 0) {
    // Domain changed mid-refresh — re-read and do not apply stale verification.
    return getOrgCustomDomainState(orgId);
  }

  const [persisted] = updated;
  if (!persisted) {
    return getOrgCustomDomainState(orgId);
  }

  return toState(persisted, Boolean(config), { custom: customVerification, auth: authVerification });
}
