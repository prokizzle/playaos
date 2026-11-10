import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: (...a: unknown[]) => core.fn(...a),
}));

const anno = vi.hoisted(() => ({ get: vi.fn(), addNote: vi.fn(), setTags: vi.fn(), setScore: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/annotations", () => ({
  getAnnotations: (...a: unknown[]) => anno.get(...a),
  addNote: (...a: unknown[]) => anno.addNote(...a),
  setTags: (...a: unknown[]) => anno.setTags(...a),
  setScore: (...a: unknown[]) => anno.setScore(...a),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

// The archived-event check on annotation writes (ADR-128/132); writable unless a test says not.
const TX = vi.hoisted(() => ({ tx: "annotation-write" }));
const eventCheck = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../../../../lib/application-event-writable", () => ({
  withWritableApplicationEvent: async (orgId: string, id: string, write: (tx: unknown) => Promise<unknown>) => {
    await eventCheck.fn(orgId, id);
    return write(TX);
  },
}));

import { embedAdminApplications } from "../applications";

function patch(id: string, body: unknown) {
  return embedAdminApplications.request(`/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  eventCheck.fn.mockReset().mockResolvedValue(undefined);
  auth.fn.mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    supabaseUserId: "s-1",
    role: "admin",
    name: "Admin One",
    error: null,
  });
});

describe("PATCH /:id (admin transition)", () => {
  it("200 on successful transition", async () => {
    core.fn.mockResolvedValue({ ok: true, value: { applicationId: "app-1", status: "approved" } });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ applicationId: "app-1", status: "approved" });
  });

  it("404 when core returns not_found", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "not_found", error: "Application not found" });
    const res = await patch("missing", { to: "approved" });
    expect(res.status).toBe(404);
  });

  it("400 when core returns invalid_transition", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "invalid_transition", error: "bad" });
    const res = await patch("app-1", { to: "invite_sent" });
    expect(res.status).toBe(400);
  });

  it("409 when core returns capacity", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "capacity", error: "full" });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(409);
  });

  it("403 event_read_only when the application's event is archived (ADR-128/132)", async () => {
    // Arrange
    core.fn.mockResolvedValue({ ok: false, code: "event_read_only", error: "This event is archived and read-only" });

    // Act
    const res = await patch("app-1", { to: "approved" });

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "event_read_only" });
  });

  it("409 event_full when the approval would take a seat the event lacks (playa-0i3qp.11.59)", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "event_full", error: "This event is full." });

    const res = await patch("app-1", { to: "approved" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This event is full.", code: "event_full" });
  });

  it("500 when core returns internal", async () => {
    // Arrange
    core.fn.mockResolvedValue({ ok: false, code: "internal", error: "Failed to transition application" });

    // Act
    const res = await patch("app-1", { to: "approved" });

    // Assert
    expect(res.status).toBe(500);
  });

  it("400 on invalid body (bad status enum)", async () => {
    const res = await patch("app-1", { to: "not_a_status" });
    expect(res.status).toBe(400);
    expect(core.fn).not.toHaveBeenCalled();
  });

  it("403 when the admin auth fails", async () => {
    auth.fn.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      name: null,
      error: "Admin access required",
      status: 403,
    });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(403);
  });
});

describe("annotations routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.fn.mockResolvedValue({
      orgId: "org-1",
      profileId: "admin-1",
      supabaseUserId: "s-1",
      role: "admin",
      name: "Admin One",
      error: null,
    });
  });

  it("GET /:id/annotations → 200", async () => {
    anno.get.mockResolvedValue({ ok: true, value: { notes: [], tags: ["x"], scores: [] } });
    const res = await embedAdminApplications.request("/app-1/annotations", { headers: { authorization: "Bearer t" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notes: [], tags: ["x"], scores: [] });
  });

  it("POST /:id/notes → 201 and derives author from auth", async () => {
    anno.addNote.mockResolvedValue({
      ok: true,
      value: { id: "n1", authorId: "admin-1", authorName: "Admin One", body: "hi", createdAt: "t" },
    });
    const res = await embedAdminApplications.request("/app-1/notes", {
      method: "POST",
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ body: "hi", authorId: "HACKER" }),
    });
    expect(res.status).toBe(201);
    expect(anno.addNote).toHaveBeenCalledWith(
      expect.objectContaining({ authorId: "admin-1", authorName: "Admin One" }),
    );
  });

  it("POST /:id/notes → 400 on empty body", async () => {
    const res = await embedAdminApplications.request("/app-1/notes", {
      method: "POST",
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ body: "" }),
    });
    expect(res.status).toBe(400);
    expect(anno.addNote).not.toHaveBeenCalled();
  });

  it("PUT /:id/tags → 200", async () => {
    anno.setTags.mockResolvedValue({ ok: true, value: ["a"] });
    const res = await embedAdminApplications.request("/app-1/tags", {
      method: "PUT",
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ tags: ["a"] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(["a"]);
  });

  it("PUT /:id/scores → 200 and derives admin from auth", async () => {
    anno.setScore.mockResolvedValue({
      ok: true,
      value: { adminId: "admin-1", adminName: "Admin One", value: 4, updatedAt: "t" },
    });
    const res = await embedAdminApplications.request("/app-1/scores", {
      method: "PUT",
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ value: 4 }),
    });
    expect(res.status).toBe(200);
    expect(anno.setScore).toHaveBeenCalledWith(
      expect.objectContaining({ adminId: "admin-1", adminName: "Admin One", value: 4 }),
    );
  });

  it("PUT /:id/scores → 404 when core says not_found", async () => {
    anno.setScore.mockResolvedValue({ ok: false, code: "not_found", error: "missing" });
    const res = await embedAdminApplications.request("/app-1/scores", {
      method: "PUT",
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify({ value: 4 }),
    });
    expect(res.status).toBe(404);
  });

  it("annotation routes 403 on auth failure", async () => {
    auth.fn.mockResolvedValue({
      orgId: null,
      profileId: null,
      supabaseUserId: null,
      role: null,
      name: null,
      error: "Admin access required",
      status: 403,
    });
    const res = await embedAdminApplications.request("/app-1/annotations", { headers: { authorization: "Bearer t" } });
    expect(res.status).toBe(403);
  });
});

describe("annotation writes on an archived event's application (ADR-128/132)", () => {
  const writes = [
    { name: "POST /:id/notes", path: "/app-1/notes", method: "POST", body: { body: "hi" }, core: anno.addNote },
    { name: "PUT /:id/tags", path: "/app-1/tags", method: "PUT", body: { tags: ["a"] }, core: anno.setTags },
    { name: "PUT /:id/scores", path: "/app-1/scores", method: "PUT", body: { value: 4 }, core: anno.setScore },
  ];
  const send = (path: string, method: string, body: unknown) =>
    embedAdminApplications.request(path, {
      method,
      headers: { authorization: "Bearer t", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it.each(writes)("$name answers 403 event_read_only and writes nothing", async ({ path, method, body, core }) => {
    // Arrange
    const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");
    eventCheck.fn.mockRejectedValue(new EventReadOnlyError("event-1"));

    // Act
    const res = await send(path, method, body);

    // Assert
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "This event is archived and read-only", code: "event_read_only" });
    expect(eventCheck.fn).toHaveBeenCalledWith("org-1", "app-1");
    expect(core).not.toHaveBeenCalled();
  });

  it.each(writes)("$name answers 404 when the application's event is gone", async ({ path, method, body, core }) => {
    // Arrange
    const { NotFoundError } = await import("../../../../lib/errors");
    eventCheck.fn.mockRejectedValue(new NotFoundError("Event"));

    // Act
    const res = await send(path, method, body);

    // Assert
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Event not found", code: "not_found" });
    expect(core).not.toHaveBeenCalled();
  });

  it("writes on the checked transaction for a writable event", async () => {
    // Arrange
    anno.setTags.mockResolvedValue({ ok: true, value: ["a"] });

    // Act
    const res = await send("/app-1/tags", "PUT", { tags: ["a"] });

    // Assert
    expect(res.status).toBe(200);
    expect(anno.setTags).toHaveBeenCalledWith({ db: TX, orgId: "org-1", applicationId: "app-1", tags: ["a"] });
  });
});
