#!/usr/bin/env node
// Submit all sitemap URLs to IndexNow (Bing / Copilot, Yandex, Seznam, Naver).
// Google does not participate in IndexNow — it relies on sitemap.xml + crawling.
//
// Usage:
//   pnpm ping-indexnow                            # uses default prod host
//   SITE_URL=https://staging.example.com pnpm ping-indexnow
//
// When to run:
//   - Manually after meaningful content updates
//   - Or wire to a Vercel Deploy Hook → GitHub Action calling this script
//
// Spec: https://www.indexnow.org/documentation

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "..", "public");
const SITE_URL = (process.env.SITE_URL ?? "https://brcpickleballclub.com").replace(/\/$/, "");
const HOST = new URL(SITE_URL).host;

function findKey() {
  const files = readdirSync(PUBLIC_DIR);
  const keyFile = files.find((f) => /^[a-zA-Z0-9-]{8,128}\.txt$/.test(f));
  if (!keyFile) {
    throw new Error(
      `No IndexNow key file found in ${PUBLIC_DIR}. Expected a *.txt file with an 8-128 char [a-zA-Z0-9-] basename.`,
    );
  }
  return keyFile.replace(/\.txt$/, "");
}

async function getSitemapUrls() {
  const sitemapUrl = `${SITE_URL}/sitemap.xml`;
  const res = await fetch(sitemapUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch sitemap at ${sitemapUrl}: ${res.status} ${res.statusText}`);
  }
  const xml = await res.text();
  const matches = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)];
  return matches.map((m) => m[1]);
}

async function main() {
  const key = findKey();
  const keyLocation = `${SITE_URL}/${key}.txt`;
  const urlList = await getSitemapUrls();

  if (urlList.length === 0) {
    console.error(`No <loc> entries found in sitemap`);
    process.exit(1);
  }

  const body = { host: HOST, key, keyLocation, urlList };

  console.log(`Submitting ${urlList.length} URL(s) to IndexNow:`);
  for (const u of urlList) console.log(`  • ${u}`);
  console.log(`Key location: ${keyLocation}`);

  const res = await fetch("https://api.indexnow.org/IndexNow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });

  const status = `${res.status} ${res.statusText}`;
  // IndexNow returns: 200 (accepted), 202 (received), 400 (bad request),
  // 403 (key file mismatch), 422 (URLs don't match host), 429 (too many).
  if (res.status === 200 || res.status === 202) {
    console.log(`✓ IndexNow accepted: ${status}`);
    process.exit(0);
  }

  const text = await res.text().catch(() => "");
  console.error(`✗ IndexNow rejected: ${status}`);
  if (text) console.error(text);
  process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
