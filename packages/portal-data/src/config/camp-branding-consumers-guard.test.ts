import { describe, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * PLA-1050/1101 — ratchet guard against new per-tenant reads of `getCampBranding()`.
 *
 * `getCampBranding()` (packages/portal-data/src/config/camp.ts) is env-derived: one value
 * for every org, since `apps/portal` is a single deployment serving every `{slug}.playaos.app`.
 * `.name`/`.shortName` are its only remaining tenant-identity fields (campType, budgetEmail,
 * classifiedsUrl, and instagramHandle were moved to org-scoped sources in PLA-1050) — everything
 * else on the interface (appUrl, siteUrl, emailFrom, emailFromName, contactEmail, inboundDomain,
 * givebutterUrl) is genuinely global infrastructure config.
 *
 * The correct per-org source is `getOrgName(orgId)` / `getOrgBranding(orgId)`
 * (packages/portal-data/src/config/org-branding.ts), which reads `organizations.name`.
 *
 * As of PLA-1101, every file below now accepts an org-scoped override prop (`campName`, matching
 * `application-status.tsx`'s pattern from PLA-1048) and every LIVE caller threads it through —
 * `getCampBranding()` only remains as the intentional fallback for previews and no-org contexts
 * (seed scripts, the email-preview page). That fallback is permanent by design, not a TODO, so
 * these files are not expected to ever leave this list. `givebutterUrl` in
 * `applications/transition.ts` is a known, deliberately deferred exception — see that file's
 * comment; converting it to the per-org `givebutter_widgets` system is a separate, larger change.
 * New files are NOT allowed to join this list without a deliberate edit here, so the surface can
 * only shrink or stay flat, never grow silently.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../../..");

const ALLOWED_CONSUMERS = [
  "apps/portal/src/app/admin/applications/actions.test-harness.ts",
  // Global receiving domain and platform sender only; application identity is resolved per org.
  "packages/portal-data/src/applications/receive-reply.ts",
  "packages/portal-data/src/applications/transition.ts",
  "packages/portal-data/src/config/app-url.ts",
  "packages/portal-data/src/config/org-branding.ts",
  "packages/portal-data/src/contracts/emails.ts",
  "packages/portal-data/src/contracts/login-redirect.ts",
  "packages/portal-data/src/email/components/unsubscribe-footer.tsx",
  "packages/portal-data/src/email/email-content.ts",
  "packages/portal-data/src/email/support-request.ts",
  "packages/portal-data/src/email/templates/application-received.tsx",
  "packages/portal-data/src/email/templates/application-status.tsx",
  "packages/portal-data/src/email/templates/donation-thanks.tsx",
  "packages/portal-data/src/email/templates/interview-cancellation.tsx",
  "packages/portal-data/src/email/templates/interview-confirmation.tsx",
  "packages/portal-data/src/email/templates/meeting-invitation.tsx",
  "packages/portal-data/src/email/templates/onboarding-reminder.tsx",
  "packages/portal-data/src/email/templates/payment-confirmation.tsx",
  "packages/portal-data/src/email/templates/payment-reminder.tsx",
  "packages/portal-data/src/email/templates/shift-assignment-notification.tsx",
  "src/config/app-config.ts",
  "src/lib/app-url.ts",
].sort();

const SCAN_DIRS = ["apps", "packages", "src", "services"];
const SKIP_DIR_NAMES = new Set(["node_modules", "dist", ".next", ".turbo"]);

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      out.push(...listSourceFiles(join(dir, entry.name)));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".test.tsx")) continue;
    out.push(join(dir, entry.name));
  }
  return out;
}

function findConsumers(): string[] {
  const campConfigPath = resolve(REPO_ROOT, "packages/db"); // sentinel to confirm REPO_ROOT resolved correctly
  if (!statSync(campConfigPath, { throwIfNoEntry: false })) {
    throw new Error(`Could not resolve repo root from test file location: ${REPO_ROOT}`);
  }

  const files: string[] = [];
  for (const dir of SCAN_DIRS) {
    const full = resolve(REPO_ROOT, dir);
    if (!statSync(full, { throwIfNoEntry: false })) continue;
    files.push(...listSourceFiles(full));
  }

  const consumers: string[] = [];
  for (const file of files) {
    const rel = relative(REPO_ROOT, file).replaceAll("\\", "/");
    if (rel === "packages/portal-data/src/config/camp.ts") continue; // the definition itself
    const source = readFileSync(file, "utf8");
    if (/\bgetCampBranding\b/.test(source)) consumers.push(rel);
  }
  return consumers.sort();
}

describe("getCampBranding() consumer ratchet", () => {
  it("matches the frozen allowlist exactly — no new consumers, no stale entries", () => {
    const actual = findConsumers();
    const added = actual.filter((f) => !ALLOWED_CONSUMERS.includes(f));
    const removed = ALLOWED_CONSUMERS.filter((f) => !actual.includes(f));

    if (added.length > 0) {
      throw new Error(
        `New getCampBranding() consumer(s) not in the allowlist:\n${added.map((f) => `  + ${f}`).join("\n")}\n\n` +
          "getCampBranding() is env-derived — one value for every org. Use getOrgName(orgId) / " +
          "getOrgBranding(orgId) from packages/portal-data/src/config/org-branding.ts instead for " +
          "per-tenant identity (name), or a camp_settings-backed accessor for other per-org config. " +
          "If the new usage is genuinely global (appUrl, siteUrl, emailFrom, emailFromName, " +
          "contactEmail for platform-level notices, inboundDomain, givebutterUrl), add it to " +
          "ALLOWED_CONSUMERS in this file with a one-line reason.",
      );
    }

    if (removed.length > 0) {
      throw new Error(
        `Stale allowlist entries — these files no longer read getCampBranding(), remove them:\n${removed
          .map((f) => `  - ${f}`)
          .join("\n")}`,
      );
    }
  }, 30_000);
});
