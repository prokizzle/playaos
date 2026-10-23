/**
 * Add SES DNS records to Squarespace for wafflecamp.com
 *
 * Run: pnpm run add-ses-dns
 *
 * You must be logged into Squarespace. Opens browser, navigates to DNS settings,
 * and adds the 5 missing SES records. Log in manually when prompted.
 */

import { chromium } from "playwright";

const DNS_URL = "https://account.squarespace.com/domains/managed/wafflecamp.com/dns/dns-settings";

const RECORDS_TO_ADD = [
  {
    type: "CNAME" as const,
    host: "zbtq6exw2hhzlyegg47hwhf5sfdy37da._domainkey",
    data: "zbtq6exw2hhzlyegg47hwhf5sfdy37da.dkim.amazonses.com",
    priority: null as number | null,
  },
  {
    type: "CNAME" as const,
    host: "vvahsrygmbt2xsygan7hppp623neqel6._domainkey",
    data: "vvahsrygmbt2xsygan7hppp623neqel6.dkim.amazonses.com",
    priority: null as number | null,
  },
  {
    type: "MX" as const,
    host: "mail",
    data: "feedback-smtp.us-east-1.amazonses.com",
    priority: 10,
  },
  {
    type: "TXT" as const,
    host: "mail",
    data: "v=spf1 include:amazonses.com ~all",
    priority: null as number | null,
  },
  {
    type: "TXT" as const,
    host: "_dmarc",
    data: "v=DMARC1; p=none;",
    priority: null as number | null,
  },
];

async function addRecord(
  page: Awaited<ReturnType<typeof chromium.launch>>["contexts"][0]["pages"][0],
  record: (typeof RECORDS_TO_ADD)[0],
  index: number,
) {
  console.log(`\n[${index + 1}/${RECORDS_TO_ADD.length}] Adding ${record.type} ${record.host}...`);

  const addBtn = page.getByRole("button", { name: /add record/i });
  await addBtn.click();
  await page.waitForTimeout(500);

  const typeSelect = page.locator("select, [role='combobox']").first();
  await typeSelect.selectOption({ label: new RegExp(record.type, "i") });
  await page.waitForTimeout(300);

  const hostInput = page
    .getByLabel(/host/i)
    .or(page.locator('input[placeholder*="Host" i], input[name*="host" i]'))
    .first();
  await hostInput.fill(record.host);
  await page.waitForTimeout(200);

  const dataInput = page
    .getByLabel(/data|value|target/i)
    .or(page.locator('input[placeholder*="Data" i], input[placeholder*="Value" i], input[name*="data" i]'))
    .first();
  await dataInput.fill(record.data);

  if (record.priority !== null) {
    const priorityInput = page
      .getByLabel(/priority/i)
      .or(page.locator('input[placeholder*="Priority" i], input[name*="priority" i]'))
      .first();
    await priorityInput.fill(String(record.priority));
  }

  const saveBtn = page.getByRole("button", { name: /save|add|submit|confirm/i });
  await saveBtn.click();
  await page.waitForTimeout(1500);
}

async function main() {
  console.log("Launching browser...");
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    console.log("Navigating to Squarespace DNS settings...");
    await page.goto(DNS_URL, { waitUntil: "networkidle" });

    const isLoginPage = await page
      .getByText(/sign in|log in|email|password/i)
      .isVisible()
      .catch(() => false);
    if (isLoginPage) {
      console.log("\n⚠️  Please log in to Squarespace in the browser window.");
      console.log("   Press Enter here when you're on the DNS settings page...");
      await new Promise<void>((resolve) => {
        process.stdin.once("data", () => resolve());
      });
    }

    await page.waitForSelector("text=Custom records", { timeout: 30_000 });

    for (let i = 0; i < RECORDS_TO_ADD.length; i++) {
      try {
        await addRecord(page, RECORDS_TO_ADD[i], i);
      } catch (err) {
        console.error(`Failed to add record ${i + 1}:`, err);
        console.log("You can add the remaining records manually. Keeping browser open...");
        await page.waitForTimeout(60_000); // Keep browser open for manual completion
      }
    }

    console.log("\n✅ Done. Run 'pnpm test:e2e -- dns-ses' to verify DNS.");
    console.log("\nNote: Fix the broken DKIM record (edjyj6vubwvuoh2bcr44twitnpqbrmo2) manually:");
    console.log("  Delete the one with dots/spaces in the host, add new with host:");
    console.log("  edjyj6vubwvuoh2bcr44twitnpqbrmo2._domainkey");
  } catch (err) {
    console.error("Error:", err);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

main();
