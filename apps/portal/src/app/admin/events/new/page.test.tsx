// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  requireOrgContext: vi.fn(),
  createEventAction: vi.fn(),
  form: vi.fn((_props: unknown) => null),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ notFound: vi.fn(), redirect: mocks.redirect }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.requireAdminContext,
  requireOrgContext: mocks.requireOrgContext,
}));
vi.mock("@playa-os/db/queries", () => ({ getEventById: vi.fn() }));
vi.mock("../actions", () => ({ createEventAction: mocks.createEventAction }));
vi.mock("../event-form", () => ({ EventForm: mocks.form }));

import { EMPTY_EVENT_FORM } from "../event-form-input";
import NewEventPage from "./page";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@x" };

describe("new event page", () => {
  beforeEach(() => {
    mocks.requireAdminContext.mockReset().mockResolvedValue(ADMIN);
    mocks.requireOrgContext.mockReset().mockResolvedValue(ADMIN);
    mocks.form.mockReset().mockImplementation(() => null);
  });

  it("renders an empty draft form wired to the create action", async () => {
    const view = await renderServerComponent(NewEventPage());

    expect(view.getByRole("heading", { level: 1, name: "New event" })).toBeTruthy();
    expect(mocks.form.mock.calls[0]?.[0]).toMatchObject({
      mode: "create",
      status: "draft",
      defaultValues: EMPTY_EVENT_FORM,
      cancelHref: "/admin/events",
      actions: { save: mocks.createEventAction },
    });
  });

  it("sends a scoped finance admin back to the workspace", async () => {
    mocks.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    await expect(renderServerComponent(NewEventPage())).rejects.toThrow("REDIRECT:/admin/events");
    expect(mocks.form).not.toHaveBeenCalled();
  });
});
