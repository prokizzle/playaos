import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { appendInterestRow } from "./sheetdb";
const application = {
  name: "Person",
  email: "person@example.test",
  phone: "",
  playaName: "",
  city: "City",
  burnYears: "0",
  skill: "beginner",
  housing: "tent",
  bikeInterest: false,
  contribution: "",
  notes: "Private notes",
};
beforeEach(() => vi.stubEnv("SHEETDB_URL", "http://127.0.0.1:4381/synthetic-sheet"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("makes one append attempt and never reads/logs an arbitrary failed provider body", async () => {
  const text = vi.fn().mockResolvedValue("Private applicant response body"),
    fetch = vi.fn().mockResolvedValue({ ok: false, status: 503, text });
  vi.stubGlobal("fetch", fetch);
  expect(await appendInterestRow(application)).toEqual({ ok: false, reason: "http-503" });
  expect(fetch).toHaveBeenCalledOnce();
  expect(text).not.toHaveBeenCalled();
});
it("retains collected mirror fields without inventing consent", async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", fetch);
  expect(await appendInterestRow(application)).toEqual({ ok: true });
  const payload = JSON.parse(fetch.mock.calls[0][1].body);
  expect(payload.data).toMatchObject({
    name: "Person",
    email: "person@example.test",
    bike_interest: "No",
    notes: "Private notes",
  });
  expect(payload.data).not.toHaveProperty("birthday");
  expect(payload.data).not.toHaveProperty("agrees_to_principles");
});
