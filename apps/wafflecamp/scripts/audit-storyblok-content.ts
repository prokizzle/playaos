/**
 * Storyblok Content Audit Script
 *
 * Fetches all published stories from Storyblok and dumps them as structured JSON
 * for comparison against hardcoded defaults in the codebase.
 *
 * Usage: npx tsx scripts/audit-storyblok-content.ts
 *
 * Requires: NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN in .env.local
 */

import { config } from "dotenv";

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

config({ path: ".env.local" });

const TOKEN = process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN;
if (!TOKEN) {
  console.error("Missing NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN in .env.local");
  process.exit(1);
}

const STORYBLOK_API = "https://api.storyblok.com/v2/cdn";

// All known story slugs used in the app
const STORY_SLUGS = [
  // Landing
  "landing",
  // Auth
  "login",
  "verify",
  // Apply wizard
  "apply/apply-signup",
  "apply/apply-status",
  "apply/apply-step-0",
  "apply/apply-step-1",
  "apply/apply-step-2",
  "apply/apply-step-3",
  "apply/apply-step-4",
  "apply/apply-step-5",
  // Pay Dues
  "members/pay-dues-page",
  // Email base
  "emails/base",
];

interface StoryResult {
  slug: string;
  found: boolean;
  name?: string;
  created_at?: string;
  published_at?: string;
  content?: Record<string, unknown>;
  component?: string;
  body_block_count?: number;
  body_block_types?: string[];
}

async function fetchStory(slug: string): Promise<StoryResult> {
  try {
    const url = `${STORYBLOK_API}/stories/${slug}?token=${TOKEN}&version=published`;
    const res = await fetch(url);

    if (res.status === 404) {
      return { slug, found: false };
    }

    if (!res.ok) {
      console.error(`  HTTP ${res.status} for ${slug}`);
      return { slug, found: false };
    }

    const json = await res.json();
    const story = json.story;
    const content = story?.content || {};
    const body = Array.isArray(content.body) ? content.body : [];

    return {
      slug,
      found: true,
      name: story.name,
      created_at: story.created_at,
      published_at: story.published_at,
      content,
      component: content.component,
      body_block_count: body.length,
      body_block_types: body.map((b: { component?: string }) => b.component).filter(Boolean),
    };
  } catch (err) {
    console.error(`  Error fetching ${slug}:`, err);
    return { slug, found: false };
  }
}

function summarizeContent(content: Record<string, unknown>): Record<string, string> {
  const summary: Record<string, string> = {};

  for (const [key, value] of Object.entries(content)) {
    if (key === "_uid" || key === "component" || key === "_editable") continue;

    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        summary[key] = "(empty string)";
      } else if (trimmed.length > 100) {
        summary[key] = `"${trimmed.slice(0, 100)}..." (${trimmed.length} chars)`;
      } else {
        summary[key] = `"${trimmed}"`;
      }
    } else if (typeof value === "number" || typeof value === "boolean") {
      summary[key] = String(value);
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        summary[key] = "[] (empty array)";
      } else if (value[0]?.component) {
        summary[key] = `[${value.length} blocks: ${value.map((b: { component?: string }) => b.component).join(", ")}]`;
      } else {
        summary[key] = `[${value.length} items]`;
      }
    } else if (value && typeof value === "object") {
      const keys = Object.keys(value);
      if ("type" in value && value.type === "doc") {
        summary[key] = "(richtext document)";
      } else if ("filename" in value) {
        summary[key] = `(asset: ${(value as { filename?: string }).filename || "no url"})`;
      } else {
        summary[key] = `{${keys.length} fields: ${keys.slice(0, 5).join(", ")}${keys.length > 5 ? "..." : ""}}`;
      }
    } else if (value === null || value === undefined) {
      summary[key] = "(null)";
    }
  }

  return summary;
}

async function main() {
  console.log("Storyblok Content Audit");
  console.log("=======================\n");

  const results: StoryResult[] = [];
  const outputDir = join(process.cwd(), "docs", "plans");
  mkdirSync(outputDir, { recursive: true });

  for (const slug of STORY_SLUGS) {
    process.stdout.write(`Fetching ${slug}... `);
    const result = await fetchStory(slug);
    results.push(result);

    if (!result.found) {
      console.log("NOT FOUND (404)");
    } else {
      console.log(`OK — ${result.body_block_count} blocks [${result.body_block_types?.join(", ") || "none"}]`);
    }

    // Rate limit courtesy
    await new Promise((r) => setTimeout(r, 200));
  }

  // Write full JSON dump
  const fullDump = results
    .filter((r) => r.found)
    .map((r) => ({
      slug: r.slug,
      name: r.name,
      published_at: r.published_at,
      content: r.content,
    }));
  writeFileSync(join(outputDir, "storyblok-content-dump.json"), JSON.stringify(fullDump, null, 2));

  // Write summary report
  let report = "# Storyblok Content Audit\n\n";
  report += `**Date:** ${new Date().toISOString().split("T")[0]}\n`;
  report += `**Stories audited:** ${STORY_SLUGS.length}\n`;
  report += `**Found:** ${results.filter((r) => r.found).length}\n`;
  report += `**Missing (404):** ${results.filter((r) => !r.found).length}\n\n`;

  report += "## Summary\n\n";
  report += "| Slug | Status | Component | Blocks | Block Types |\n";
  report += "|------|--------|-----------|--------|-------------|\n";
  for (const r of results) {
    if (r.found) {
      report += `| ${r.slug} | Found | ${r.component} | ${r.body_block_count} | ${r.body_block_types?.join(", ") || "—"} |\n`;
    } else {
      report += `| ${r.slug} | **404** | — | — | — |\n`;
    }
  }

  report += "\n## Content Details\n\n";
  for (const r of results) {
    if (!r.found) {
      report += `### ${r.slug}\n\n**Status:** Not found (404) — code uses hardcoded defaults\n\n`;
      continue;
    }

    report += `### ${r.slug}\n\n`;
    report += `- **Name:** ${r.name}\n`;
    report += `- **Published:** ${r.published_at}\n`;
    report += `- **Component:** ${r.component}\n`;
    report += `- **Blocks:** ${r.body_block_count}\n\n`;

    // Summarize top-level fields
    if (r.content) {
      const summary = summarizeContent(r.content);
      if (Object.keys(summary).length > 0) {
        report += "**Top-level fields:**\n\n";
        for (const [key, val] of Object.entries(summary)) {
          report += `- \`${key}\`: ${val}\n`;
        }
        report += "\n";
      }

      // Summarize each block
      const body = Array.isArray(r.content.body) ? r.content.body : [];
      if (body.length > 0) {
        report += "**Blocks:**\n\n";
        for (let i = 0; i < body.length; i++) {
          const block = body[i] as Record<string, unknown>;
          report += `${i + 1}. **${block.component}**\n`;
          const blockSummary = summarizeContent(block);
          for (const [key, val] of Object.entries(blockSummary)) {
            report += `   - \`${key}\`: ${val}\n`;
          }
          report += "\n";
        }
      }
    }
  }

  writeFileSync(join(outputDir, "storyblok-content-audit.md"), report);

  console.log("\n--- Results ---");
  console.log(`Full JSON dump: docs/plans/storyblok-content-dump.json`);
  console.log(`Summary report: docs/plans/storyblok-content-audit.md`);

  // Domain summary
  console.log("\n--- Domain Analysis ---");
  const domains = {
    Email: ["emails/base"],
    Landing: ["landing"],
    Auth: ["login", "verify"],
    "Apply Wizard": STORY_SLUGS.filter((s) => s.startsWith("apply/")),
    "Pay Dues": ["members/pay-dues-page"],
  };

  for (const [domain, slugs] of Object.entries(domains)) {
    const domainResults = results.filter((r) => slugs.includes(r.slug));
    const found = domainResults.filter((r) => r.found).length;
    const missing = domainResults.filter((r) => !r.found).length;
    const totalBlocks = domainResults.reduce((sum, r) => sum + (r.body_block_count || 0), 0);
    console.log(`${domain}: ${found} found, ${missing} missing, ${totalBlocks} total blocks`);
  }
}

main().catch(console.error);
