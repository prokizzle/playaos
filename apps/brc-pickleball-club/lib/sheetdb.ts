import * as Sentry from "@sentry/nextjs";
import type { InterestApplication } from "./email";

export type SheetDBResult = { ok: true } | { ok: false; reason: string };

// Required Google Sheet column headers (row 1) — must match exactly:
//   submitted_at | name | playa_name | email | phone | city | burns
//   | pickleball_level | housing | bike_interest | contribution | notes
//
// Get SHEETDB_URL from https://sheetdb.io after connecting the sheet.
// SHEETDB_TOKEN is optional — only set if the SheetDB endpoint requires auth.

const endpoint = () => process.env.SHEETDB_URL ?? null;
const token = () => process.env.SHEETDB_TOKEN;

export async function appendInterestRow(
  app: InterestApplication,
): Promise<SheetDBResult> {
  const url = endpoint();
  if (!url) {
    console.warn("[sheetdb] SHEETDB_URL missing — skipping row write");
    return { ok: false, reason: "no-endpoint" };
  }

  const row = {
    submitted_at: new Date().toISOString(),
    name: app.name,
    playa_name: app.playaName,
    email: app.email,
    phone: app.phone,
    city: app.city,
    burns: app.burnYears,
    pickleball_level: app.skill,
    housing: app.housing,
    bike_interest: app.bikeInterest ? "Yes" : "No",
    contribution: app.contribution,
    notes: app.notes,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const apiToken = token();
  if (apiToken) headers["Authorization"] = `Bearer ${apiToken}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: row }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(
        `SheetDB returned ${res.status} ${res.statusText}: ${body.slice(0, 200)}`,
      );
      Sentry.captureException(err, {
        tags: { kind: "sheetdb", op: "append-interest" },
      });
      return { ok: false, reason: `http-${res.status}` };
    }

    return { ok: true };
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "sheetdb", op: "append-interest" },
    });
    return { ok: false, reason: "exception" };
  }
}
