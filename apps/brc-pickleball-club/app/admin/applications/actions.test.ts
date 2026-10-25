import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";
const { session, year, detail, list, workflow, annotations, activity, addNote, setTags, setScore, capture, revalidate } =
  vi.hoisted(() => ({
    session: vi.fn(),
    year: vi.fn(),
    detail: vi.fn(),
    list: vi.fn(),
    workflow: vi.fn(),
    annotations: vi.fn(),
    activity: vi.fn(),
    addNote: vi.fn(),
    setTags: vi.fn(),
    setScore: vi.fn(),
    capture: vi.fn(),
    revalidate: vi.fn(),
  }));
vi.mock("@/lib/playaos/session", () => ({ getSession: session }));
vi.mock("@/lib/playaos/member-context", () => ({ readMemberCampYear: year }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("@sentry/nextjs", () => ({ captureException: capture }));
import { loadApplicationQueue, loadApplicationRecord, runApplicationWorkflow } from "./actions";
import { saveApplicationAnnotation } from "./annotation-actions";
const id = "11111111-1111-4111-8111-111111111111";
const app = {
  id,
  userId: "applicant",
  orgId: "camp",
  year: 2031,
  status: "pending",
  createdAt: null,
  tags: [],
  email: "ada@example.test",
  firstName: "Ada",
  lastName: null,
  workflowCapabilities: {
    invite: { enabled: true },
    interviewNote: { enabled: true },
    transitions: [
      { to: "approved", enabled: true },
      { to: "rejected", enabled: true },
    ],
    annotations: { notes: true, tags: true, scores: true },
  },
};
beforeEach(() => {
  revalidate.mockReset();
  for (const mock of [
    session,
    year,
    detail,
    list,
    workflow,
    annotations,
    activity,
    addNote,
    setTags,
    setScore,
    capture,
  ])
    mock.mockReset();
  session.mockResolvedValue({
    claims: { orgId: "camp", profileId: "admin-profile" },
    client: {
      admin: {
        applications: {
          getDetail: detail,
          list,
          workflow,
          getAnnotations: annotations,
          activity,
          addNote,
          setTags,
          setScore,
        },
      },
    },
  });
  year.mockResolvedValue(2031);
  detail.mockResolvedValue(app);
  list.mockResolvedValue({ data: [app], nextCursor: null });
  workflow.mockResolvedValue({ applicationId: id });
  annotations.mockResolvedValue({ notes: [], tags: [], scores: [] });
  activity.mockResolvedValue({ data: [] });
  addNote.mockResolvedValue({ authorId: "admin-profile" });
  setScore.mockResolvedValue({ adminId: "admin-profile" });
});
it("reads every enriched admin page for the configured year and preserves filters without private member lookups", async () => {
  list
    .mockResolvedValueOnce({ data: [app], nextCursor: "next" })
    .mockResolvedValueOnce({ data: [{ ...app, id: "second" }], nextCursor: null });
  const response = await loadApplicationQueue({ q: "Ada", virginBurner: "true", hasReferral: "false" });
  expect(response.ok && response.value).toHaveLength(2);
  expect(list).toHaveBeenNthCalledWith(1, {
    year: 2031,
    q: "Ada",
    virginBurner: "true",
    hasReferral: "false",
    cursor: undefined,
  });
  expect(list).toHaveBeenNthCalledWith(2, {
    year: 2031,
    q: "Ada",
    virginBurner: "true",
    hasReferral: "false",
    cursor: "next",
  });
});
it("requires a verified administrator independently on list, detail, workflow and annotation actions", async () => {
  session.mockResolvedValue(null);
  for (const operation of [
    () => loadApplicationQueue(),
    () => loadApplicationRecord(id),
    () => runApplicationWorkflow(id, { action: "invite" }),
    () => saveApplicationAnnotation(id, "notes", "Note"),
  ])
    expect(await operation()).toMatchObject({ ok: false });
  expect(session).toHaveBeenCalledTimes(4);
  for (const mock of [detail, list, workflow, addNote]) expect(mock).not.toHaveBeenCalled();
});
it.each([{ orgId: "foreign" }, { year: 2030 }, { id: "different" }])(
  "refuses mismatched target data before writes: %o",
  async (changes) => {
    detail.mockResolvedValue({ ...app, ...changes });
    expect(await runApplicationWorkflow(id, { action: "invite" })).toMatchObject({ ok: false });
    expect(await saveApplicationAnnotation(id, "notes", "Private note")).toMatchObject({ ok: false });
    expect(workflow).not.toHaveBeenCalled();
    expect(addNote).not.toHaveBeenCalled();
  },
);
it("fails closed on missing server capabilities rather than deriving writes from status", async () => {
  detail.mockResolvedValue({ ...app, workflowCapabilities: undefined });
  expect(await runApplicationWorkflow(id, { action: "invite" })).toMatchObject({ ok: false });
  expect(await saveApplicationAnnotation(id, "scores", 4)).toMatchObject({ ok: false });
  expect(workflow).not.toHaveBeenCalled();
  expect(setScore).not.toHaveBeenCalled();
});
it("uses API-owned invite orchestration and validates the application receipt", async () => {
  expect(await runApplicationWorkflow(id, { action: "invite" })).toMatchObject({ ok: true });
  expect(workflow).toHaveBeenCalledExactlyOnceWith(id, { action: "invite" });
  workflow.mockResolvedValue({ applicationId: "other" });
  expect(await runApplicationWorkflow(id, { action: "invite" })).toMatchObject({ ok: false });
});
it("rechecks canonical capabilities and requires a rejection reason", async () => {
  expect(await runApplicationWorkflow(id, { action: "transition", to: "rejected" })).toMatchObject({ ok: false });
  expect(workflow).not.toHaveBeenCalled();
  expect(await runApplicationWorkflow(id, { action: "transition", to: "rejected", reason: "Timing" })).toMatchObject({
    ok: true,
  });
  expect(workflow).toHaveBeenCalledWith(id, { action: "transition", to: "rejected", reason: "Timing" });
});
it("preserves unavailable annotation/history reads as failures rather than empty canonical records", async () => {
  activity.mockRejectedValue(new Error("Upstream unavailable"));
  expect(await loadApplicationRecord(id)).toMatchObject({ ok: false });
  expect(capture).toHaveBeenCalledOnce();
});
it("distinguishes missing applications and permission denials from successful empty reads", async () => {
  detail.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Missing"));
  expect(await loadApplicationRecord(id)).toMatchObject({ ok: false });
  list.mockRejectedValue(new ApiClientError(403, "FORBIDDEN", "Denied"));
  expect(await loadApplicationQueue()).toMatchObject({ ok: false });
});
it("writes annotations with the verified API profile and validates supported tags/scores", async () => {
  expect(await saveApplicationAnnotation(id, "notes", " Internal context ")).toEqual({ ok: true });
  expect(addNote).toHaveBeenCalledWith(id, { body: "Internal context" });
  expect(await saveApplicationAnnotation(id, "tags", ["needs-interview"])).toEqual({ ok: true });
  expect(setTags).toHaveBeenCalledWith(id, { tags: ["needs-interview"] });
  expect(await saveApplicationAnnotation(id, "scores", 4)).toEqual({ ok: true });
  expect(setScore).toHaveBeenCalledWith(id, { value: 4 });
  expect(await saveApplicationAnnotation(id, "scores", 9)).toMatchObject({ ok: false });
  expect(setScore).toHaveBeenCalledOnce();
});
it("never substitutes unknown list years or foreign tenant rows", async () => {
  list.mockResolvedValue({ data: [{ ...app, orgId: "other" }], nextCursor: null });
  expect(await loadApplicationQueue()).toMatchObject({ ok: false });
});

it("does not misclassify a camp-configuration 404 as a missing application", async () => {
  const configFailure = new ApiClientError(404, "NOT_FOUND", "Camp configuration unavailable");
  year.mockRejectedValue(configFailure);
  expect(await loadApplicationRecord(id)).toMatchObject({ ok: false });
  expect(detail).not.toHaveBeenCalled();
  expect(capture).toHaveBeenCalledWith(configFailure, { tags: { kind: "playaos", op: "admin-applications" } });
});

it("leaves accepted writes to client canonical reconciliation without forcing a failing SSR refresh", async () => {
  expect(await runApplicationWorkflow(id, { action: "invite" })).toMatchObject({ ok: true });
  expect(await saveApplicationAnnotation(id, "notes", "Saved context")).toEqual({ ok: true });
  activity.mockRejectedValue(new Error("Sustained outage"));
  expect(await loadApplicationRecord(id)).toMatchObject({ ok: false });
  expect(revalidate).not.toHaveBeenCalled();
  expect(workflow).toHaveBeenCalledOnce();
  expect(addNote).toHaveBeenCalledOnce();
});
