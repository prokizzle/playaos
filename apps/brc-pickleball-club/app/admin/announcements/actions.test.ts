import { beforeEach, expect, it, vi } from "vitest";
const { admin, camp, send, revalidate } = vi.hoisted(() => ({
  admin: vi.fn(),
  camp: vi.fn(),
  send: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/playaos/admin-operations", () => ({ requireOperationsAdmin: admin }));
vi.mock("@/lib/playaos/member-context", () => ({ readMemberCamp: camp }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { sendAnnouncement } from "./actions";
beforeEach(() => {
  vi.clearAllMocks();
  admin.mockResolvedValue({ client: { admin: { announcements: { send } } } });
  camp.mockResolvedValue({ id: "camp" });
  send.mockReset();
});
it.each([
  { outcome: "full", dryRun: false, sent: 1, status: "success" },
  { outcome: "partial", dryRun: false, sent: 0, status: "partial" },
  { outcome: "ambiguous", dryRun: false, sent: 0, status: "unconfirmed" },
  { outcome: "dry", dryRun: true, sent: 0, status: "success" },
])("returns $outcome receipt without starting a follow-up server render", async ({ outcome, dryRun, sent, status }) => {
  if (outcome === "ambiguous") send.mockRejectedValue(new Error("Response lost after dispatch"));
  else send.mockResolvedValue({ sent, recipients: [{ name: "Member", email: "member@example.test" }] });
  const form = new FormData();
  form.set("subject", "News");
  form.set("body", "Message");
  if (dryRun) form.set("dryRun", "on");
  const result = await sendAnnouncement({ status: "idle" }, form);
  expect(result.status).toBe(status);
  expect(send).toHaveBeenCalledTimes(1);
  expect(revalidate).not.toHaveBeenCalled();
  expect(admin).toHaveBeenCalledTimes(1);
  expect(camp).toHaveBeenCalledTimes(1);
});
