/**
 * SES DNS Verification for wafflecamp.com
 *
 * Verifies that Squarespace DNS for wafflecamp.com aligns with SES DNS records
 * from dns-records.csv. Uses Node's dns module — no browser required.
 *
 * Run: pnpm test:e2e -- e2e/smoke/dns-ses.public.spec.ts
 * Or:  npx playwright test dns-ses
 */

import { expect, test } from "@playwright/test";

import * as dns from "node:dns";
import * as fs from "node:fs";
import * as path from "node:path";

const dnsPromises = dns.promises;

interface DnsRecord {
  type: "CNAME" | "MX" | "TXT";
  name: string;
  value: string;
}

function parseCsv(filePath: string): DnsRecord[] {
  const content = fs.readFileSync(filePath, "utf-8");
  const lines = content.trim().split("\n");
  const records: DnsRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    // Parse CSV: Type,Name,Value (Value may be quoted)
    const [type, name, ...valueParts] = line.split(",");
    const value = valueParts.join(",").trim().replace(/^"|"$/g, "");

    if (type && name && value) {
      records.push({
        type: type.trim() as DnsRecord["type"],
        name: name.trim(),
        value,
      });
    }
  }

  return records;
}

function normalizeDomain(s: string): string {
  return s.toLowerCase().replace(/\.$/, "");
}

test.describe("SES DNS verification for wafflecamp.com @public", () => {
  const csvPath = path.join(process.cwd(), "dns-records.csv");

  test.beforeAll(() => {
    if (!fs.existsSync(csvPath)) {
      throw new Error(`dns-records.csv not found at ${csvPath}`);
    }
  });

  const records = parseCsv(csvPath);

  for (const record of records) {
    if (record.type === "CNAME") {
      test(`CNAME ${record.name} → ${record.value}`, async () => {
        const results = await dnsPromises.resolveCname(record.name);
        const expected = normalizeDomain(record.value);
        const actual = results.map(normalizeDomain);
        expect(actual, `Expected CNAME ${record.name} to resolve to ${record.value}`).toContain(expected);
      });
    } else if (record.type === "MX") {
      test(`MX ${record.name} → ${record.value}`, async () => {
        const results = await dnsPromises.resolveMx(record.name);
        const [expectedPriority, expectedExchange] = record.value.split(/\s+/);
        const expected = normalizeDomain(expectedExchange);
        const match = results.find(
          (r) => String(r.priority) === expectedPriority && normalizeDomain(r.exchange) === expected,
        );
        expect(
          match,
          `Expected MX ${record.name} to have priority ${expectedPriority} → ${expectedExchange}. Got: ${JSON.stringify(results)}`,
        ).toBeDefined();
      });
    } else if (record.type === "TXT") {
      test(`TXT ${record.name} → ${record.value}`, async () => {
        const results = await dnsPromises.resolveTxt(record.name);
        const expected = record.value;
        const flattened = results.flat();
        const hasMatch = flattened.some((r) => r === expected || r.includes(expected) || expected.includes(r));
        expect(
          hasMatch,
          `Expected TXT ${record.name} to contain "${expected}". Got: ${JSON.stringify(flattened)}`,
        ).toBe(true);
      });
    }
  }
});
