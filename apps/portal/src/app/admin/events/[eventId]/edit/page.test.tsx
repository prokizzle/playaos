// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  requireOrgContext: vi.fn(),
  getEventById: vi.fn(),
  updateEventAction: vi.fn(),
  form: vi.fn((_props: unknown) => null),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.requireAdminContext,
  requireOrgContext: mocks.requireOrgContext,
}));
vi.mock("@playa-os/db/queries", () => ({ getEventById: mocks.getEventById }));
vi.mock("../../actions", () => ({ updateEventAction: mocks.updateEventAction }));
vi.mock("../../event-form", () => ({ EventForm: mocks.form }));

import EditEventPage from "./page";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@x" };
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const EVENT = {
  id: EVENT_ID,
  orgId: "org-1",
  name: "Regional Burn",
  slug: "regional-2027",
  description: null,
  location: null,
  status: "published",
  startDate: "2027-04-01",
  endDate: "2027-04-05",
  timezone: "America/Chicago",
  registrationMode: "open",
  capacity: 120,
};

const render = (eventId = EVENT_ID) => renderServerComponent(EditEventPage({ params: Promise.resolve({ eventId }) }));

describe("edit event page", () => {
  beforeEach(() => {
    for (const mock of [mocks.requireAdminContext, mocks.getEventById, mocks.updateEventAction, mocks.form]) {
      mock.mockReset();
    }
    mocks.requireAdminContext.mockResolvedValue(ADMIN);
    mocks.requireOrgContext.mockResolvedValue(ADMIN);
    mocks.form.mockImplementation(() => null);
  });

  it("prefills the form from the event and binds the save action to it", async () => {
    mocks.getEventById.mockResolvedValue(EVENT);
    mocks.updateEventAction.mockResolvedValue({ success: true, data: { id: EVENT_ID, status: "published" } });

    const view = await render();

    expect(view.getByRole("heading", { level: 1, name: "Edit Regional Burn" })).toBeTruthy();
    const props = mocks.form.mock.calls[0]?.[0] as {
      mode: string;
      status: string;
      cancelHref: string;
      defaultValues: Record<string, string>;
      actions: { save: (values: unknown) => Promise<unknown> };
    };
    expect(props).toMatchObject({ mode: "edit", status: "published", cancelHref: `/admin/events/${EVENT_ID}` });
    expect(props.defaultValues).toEqual({
      name: "Regional Burn",
      slug: "regional-2027",
      description: "",
      location: "",
      startDate: "2027-04-01",
      endDate: "2027-04-05",
      timezone: "America/Chicago",
      registrationMode: "open",
      capacity: "120",
    });

    await props.actions.save({ name: "Renamed" });
    expect(mocks.updateEventAction).toHaveBeenCalledWith(EVENT_ID, { name: "Renamed" });
  });

  it("renders not found for another org's event id", async () => {
    mocks.getEventById.mockResolvedValue(undefined);

    await expect(render()).rejects.toThrow("NOT_FOUND");
    expect(mocks.form).not.toHaveBeenCalled();
  });
});
