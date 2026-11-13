import type { MemberProfileDetails } from "@playaos/api-client";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberProfileEditor } from "./member-profile-editor";

function details(): MemberProfileDetails {
  return {
    eventId: null,
    profile: {
      id: "member",
      firstName: "Sam",
      lastName: "Camper",
      email: "sam@example.com",
      name: "Sam Camper",
      role: "member",
      status: "active",
      profilePhotoPath: null,
      referralCode: "ref",
      invitedAt: null,
      yearJoined: 2025,
      is747Alumni: false,
      createdAt: null,
      adminRoles: null,
      shiftCapabilities: null,
      phone: "555",
      emergencyContact: null,
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
      birthday: null,
      playaName: null,
      bio: null,
      homeCity: null,
      otherAllergies: null,
      dietaryRestrictions: ["vegan"],
      teamInterests: [],
      hasEpipen: true,
      tshirtSize: null,
      referredByUserId: null,
      socialMedia: null,
      showSocialsInDirectory: true,
      directoryNameDisplay: "name",
    },
    campYear: null,
    yearsAttended: [2025],
  };
}
it("saves explicit profile clears and false values without inventing attendance or annual defaults", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2027}
    />,
  );
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "" } });
  fireEvent.click(screen.getByLabelText("I carry an epipen"));
  fireEvent.click(screen.getByLabelText("Vegan"));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await screen.findByRole("status");
  expect(saveProfile).toHaveBeenCalledWith({
    year: 2027,
    profile: { phone: null, hasEpipen: false, dietaryRestrictions: [] },
  });
});
it("does not submit edits from a section hidden after editing", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  const initialProfile = details();
  const props = { initialProfile, saveProfile, loadProfile: vi.fn().mockResolvedValue(initialProfile), year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} />);
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "123" } });
  rerender(<MemberProfileEditor {...props} sections={{ basic: false }} />);
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  expect(saveProfile).not.toHaveBeenCalled();
  expect(props.loadProfile).not.toHaveBeenCalled();
});
it("retries a failed canonical read without repeating a saved mutation", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  const loadProfile = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(details());
  render(
    <MemberProfileEditor initialProfile={details()} saveProfile={saveProfile} loadProfile={loadProfile} year={2027} />,
  );
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "New bio" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  const retry = await screen.findByRole("button", { name: "Retry loading profile" });
  expect(screen.getByRole("button", { name: "Save Changes" })).toBeDisabled();
  expect(screen.getByLabelText("Bio")).toBeDisabled();
  fireEvent.click(retry);
  await screen.findByText("Profile saved successfully!");
  expect(loadProfile).toHaveBeenCalledTimes(2);
  expect(saveProfile).toHaveBeenCalledTimes(1);
});
it("keeps rejected writes editable and reports the failure", async () => {
  const loadProfile = vi.fn();
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={vi.fn().mockRejectedValue(new Error("Profile rejected"))}
      loadProfile={loadProfile}
      year={2027}
    />,
  );
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("alert")).toHaveTextContent("Profile rejected");
  expect(screen.getByLabelText("Phone")).not.toBeDisabled();
  expect(loadProfile).not.toHaveBeenCalled();
});
it("ignores a stale canonical read superseded by a newer server profile", async () => {
  let resolveRead: (value: MemberProfileDetails) => void = () => undefined;
  const loadProfile = vi.fn(
    () =>
      new Promise<MemberProfileDetails>((resolve) => {
        resolveRead = resolve;
      }),
  );
  const props = { saveProfile: vi.fn().mockResolvedValue(undefined), loadProfile, year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(loadProfile).toHaveBeenCalledTimes(1));
  const newer = details();
  newer.profile.phone = "newer";
  rerender(<MemberProfileEditor {...props} initialProfile={newer} />);
  await act(async () => resolveRead(details()));
  expect(screen.getByLabelText("Phone")).toHaveValue("newer");
});
it("exposes the unsaved public draft to a named directory preview and restores focus", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  const renderPreview = vi.fn(() => <p>Directory card</p>);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={vi.fn()}
      loadProfile={vi.fn()}
      year={2027}
      renderDirectoryPreview={renderPreview}
    />,
  );
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Unsaved bio" } });
  const trigger = screen.getByRole("button", { name: "Preview directory profile" });
  trigger.focus();
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Directory Preview" })).toBeTruthy();
  expect(renderPreview).toHaveBeenLastCalledWith(
    expect.objectContaining({ draft: { year: 2027, profile: { bio: "Unsaved bio" } } }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(trigger).toHaveFocus();
});
it("keeps canonical carrier panels separate and converts unsure transport into an explicit clear", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2027}
      eventDates={{
        rangeStart: "2027-08-01",
        rangeEnd: "2027-09-10",
        burnWeekStart: "2027-08-29",
        burnWeekEnd: "2027-09-05",
      }}
    />,
  );
  fireEvent.change(screen.getByLabelText("Arrival Transportation"), { target: { value: "burner_bus" } });
  expect(screen.getByText("Burner Bus Arrival")).toBeTruthy();
  expect(screen.queryByText("Burner Bus Departure")).toBeNull();
  fireEvent.change(screen.getByLabelText("Arrival Transportation"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ year: 2027, campYear: { transportMode: null } }));
});
it("shows history read-only by default and only clears history through explicit host opt-in", async () => {
  const initialProfile = details();
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  const props = { initialProfile, saveProfile, loadProfile: vi.fn().mockResolvedValue(initialProfile), year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} />);
  expect(screen.getByText("2025", { exact: true })).toHaveClass("badge");
  expect(screen.queryByRole("checkbox", { name: "2025" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "2027" })).toBeNull();
  rerender(<MemberProfileEditor {...props} options={{ attendanceYears: [2025, 2026] }} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "2025" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ year: 2027, yearsAttended: [] }));
});
it("releases the completed write before an obsolete hanging read and enables the newest host snapshot", async () => {
  const loadProfile = vi.fn(() => new Promise<MemberProfileDetails>(() => undefined));
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  const props = { saveProfile, loadProfile, year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(loadProfile).toHaveBeenCalledTimes(1));
  const newer = details();
  newer.profile.phone = "new canonical phone";
  rerender(<MemberProfileEditor {...props} initialProfile={newer} />);
  expect(screen.getByLabelText("Phone")).toHaveValue("new canonical phone");
  expect(screen.getByText("Profile saved successfully!")).toBeTruthy();
  expect(screen.getByLabelText("Phone")).not.toBeDisabled();
  expect(screen.getByRole("button", { name: "Save Changes" })).not.toBeDisabled();
});
it("keeps a real in-flight mutation locked across host snapshot replacement", async () => {
  let finishWrite: () => void = () => undefined;
  const saveProfile = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishWrite = resolve;
      }),
  );
  const loadProfile = vi.fn();
  const props = { saveProfile, loadProfile, year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "123" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  const differentOwner = details();
  differentOwner.profile.id = "different-owner";
  rerender(<MemberProfileEditor {...props} initialProfile={differentOwner} />);
  expect(screen.getByLabelText("Phone")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await act(async () => finishWrite());
  expect(screen.getByLabelText("Phone")).not.toBeDisabled();
  expect(loadProfile).not.toHaveBeenCalled();
  expect(saveProfile).toHaveBeenCalledTimes(1);
});

it("preserves unsaved edits across a photo-like same-owner profile refresh", () => {
  const props = { saveProfile: vi.fn(), loadProfile: vi.fn(), year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Unsaved introduction" } });
  const updatedPhoto = details();
  updatedPhoto.profile.profilePhotoPath = "new-photo.jpg";
  rerender(<MemberProfileEditor {...props} initialProfile={updatedPhoto} />);
  expect(screen.getByLabelText("Bio")).toHaveValue("Unsaved introduction");
});
it("reloads canonical data after a successful write even when the same owner refreshed during the write", async () => {
  let finishWrite: () => void = () => undefined;
  const saveProfile = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishWrite = resolve;
      }),
  );
  const canonical = details();
  canonical.profile.bio = "Saved biography";
  const loadProfile = vi.fn().mockResolvedValue(canonical);
  const props = { saveProfile, loadProfile, year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Saved biography" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  rerender(<MemberProfileEditor {...props} initialProfile={details()} />);
  expect(screen.getByLabelText("Bio")).toBeDisabled();
  await act(async () => finishWrite());
  await screen.findByText("Profile saved successfully!");
  expect(loadProfile).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Bio")).toHaveValue("Saved biography");
  rerender(<MemberProfileEditor {...props} initialProfile={canonical} />);
  expect(screen.getByText("Profile saved successfully!")).toBeTruthy();
});
it("clears the old owner's draft and ignores their write completion after switching owners", async () => {
  let finishWrite: () => void = () => undefined;
  const saveProfile = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishWrite = resolve;
      }),
  );
  const loadProfile = vi.fn();
  const props = { saveProfile, loadProfile, year: 2027 };
  const { rerender } = render(<MemberProfileEditor {...props} initialProfile={details()} />);
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Old owner's draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  const nextOwner = details();
  nextOwner.profile.id = "new-owner";
  nextOwner.profile.bio = "New owner biography";
  rerender(<MemberProfileEditor {...props} initialProfile={nextOwner} />);
  await act(async () => finishWrite());
  expect(screen.getByLabelText("Bio")).toHaveValue("New owner biography");
  expect(loadProfile).not.toHaveBeenCalled();
  expect(screen.queryByText("Profile saved successfully!")).toBeNull();
});
it("treats an unchanged year-only profile patch as a no-op", () => {
  const saveProfile = vi.fn();
  const loadProfile = vi.fn();
  render(
    <MemberProfileEditor initialProfile={details()} saveProfile={saveProfile} loadProfile={loadProfile} year={2027} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  expect(saveProfile).not.toHaveBeenCalled();
  expect(loadProfile).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Profile saved successfully!")).toBeNull();
});
it("disables the nonnullable directory placeholder while preserving nullable shirt-size clears", async () => {
  const initialProfile = details();
  initialProfile.profile.tshirtSize = "M";
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={initialProfile}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(initialProfile)}
      year={2027}
    />,
  );
  const directory = screen.getByLabelText("Directory Display Name");
  expect(directory.querySelector('option[value=""]')).toBeDisabled();
  const shirt = screen.getByLabelText("T-shirt Size");
  expect(shirt.querySelector('option[value=""]')).not.toBeDisabled();
  fireEvent.change(directory, { target: { value: "" } });
  fireEvent.change(shirt, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ year: 2027, profile: { tshirtSize: null } }));
});
it.each([
  { input: "", expected: null },
  { input: "0", expected: 0 },
])("saves container item count '$input' as $expected", async ({ input, expected }) => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2027}
    />,
  );
  fireEvent.change(screen.getByLabelText("Number of Items"), { target: { value: "2" } });
  fireEvent.change(screen.getByLabelText("Number of Items"), { target: { value: input } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saveProfile).toHaveBeenCalledWith({ year: 2027, campYear: { containerItemCount: expected } }),
  );
});

it("allows a single-name profile to save edits while retaining the first-name requirement", async () => {
  const initialProfile = details();
  initialProfile.profile.lastName = "";
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={initialProfile}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(initialProfile)}
      year={2027}
    />,
  );
  expect(screen.getByLabelText("First Name *")).toBeRequired();
  expect(screen.getByLabelText("Last Name")).not.toBeRequired();
  const form = screen.getByLabelText("Bio").closest("form");
  expect(form?.checkValidity()).toBe(true);
  fireEvent.change(screen.getByLabelText("First Name *"), { target: { value: "" } });
  expect(form?.checkValidity()).toBe(false);
  fireEvent.change(screen.getByLabelText("First Name *"), { target: { value: "Sam" } });
  expect(form?.checkValidity()).toBe(true);
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Single-name introduction" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saveProfile).toHaveBeenCalledWith({
      year: 2027,
      profile: { firstName: "Sam", bio: "Single-name introduction" },
    }),
  );
});
it("preserves an explicitly cleared surname as an empty string", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2027}
    />,
  );
  fireEvent.change(screen.getByLabelText("Last Name"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ year: 2027, profile: { lastName: "" } }));
});

it("allows stored carrier dates outside host event ranges when saving unrelated profile edits", async () => {
  const initialProfile = details();
  initialProfile.campYear = {
    year: 2027,
    transportMode: "burner_bus",
    burnerBusArrivalDate: "2027-07-31",
    departureTransportMode: "private_plane",
    privatePlaneDepartureDate: "2027-09-11",
    arrivalDate: null,
    departureDate: null,
    buildArrivalDate: null,
    burnerBusDepartureDate: null,
    burnerAirArrivalDate: null,
    burnerAirDepartureDate: null,
    privatePlaneArrivalDate: null,
    burnerBusArrivalTime: null,
    burnerBusDepartureTime: null,
    burnerAirArrivalTime: null,
    burnerAirDepartureTime: null,
    privatePlaneArrivalTime: null,
    privatePlaneDepartureTime: null,
    arrivalTime: null,
    departureTime: null,
    isBuildWeek: false,
    isStrike: false,
    wantsBikeRental: false,
    attendanceResponse: null,
    containerService: null,
    containerItemCount: null,
    containerShippingNotes: null,
    bikeTypePreference: null,
    cookOrCleanPreference: null,
    ticketStatus: null,
    ticketConfirmationNumber: null,
    ticketNotes: null,
    hasWillCallTicket: null,
  };
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={initialProfile}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(initialProfile)}
      year={2027}
      eventDates={{
        rangeStart: "2027-08-01",
        rangeEnd: "2027-09-10",
        burnWeekStart: "2027-08-29",
        burnWeekEnd: "2027-09-05",
      }}
    />,
  );
  expect(screen.getByLabelText("Burner Bus Arrival Date")).toHaveValue("2027-07-31");
  expect(screen.getByLabelText("Private Plane Departure Date")).toHaveValue("2027-09-11");
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Updated biography" } });
  expect(screen.getByLabelText("Bio").closest("form")?.checkValidity()).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ year: 2027, profile: { bio: "Updated biography" } }));
});

it("clears bike type when opting out after selecting a type", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2027}
    />,
  );
  const interest = screen.getByLabelText("I'm interested in renting a bike");
  fireEvent.click(interest);
  fireEvent.click(screen.getByRole("radio", { name: "E-bike" }));
  fireEvent.click(interest);
  expect(screen.queryByRole("radio", { name: "E-bike" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saveProfile).toHaveBeenCalledWith({
      year: 2027,
      campYear: { wantsBikeRental: false, bikeTypePreference: null },
    }),
  );
});
it("edits travel inside an event's own window when the event has no phase dates", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2031}
      eventDates={{ rangeStart: "2031-07-01", rangeEnd: "2031-07-05" }}
    />,
  );
  const arrival = screen.getByLabelText("Arrival Date");
  expect(arrival).toHaveAttribute("min", "2031-07-01");
  expect(arrival).toHaveAttribute("max", "2031-07-05");
  expect(screen.getByLabelText("Departure Date")).toHaveAttribute("max", "2031-07-05");
  // Build week and strike are burn-week phases; an event without them offers neither.
  expect(screen.queryByLabelText("I'm joining build week")).toBeNull();
  expect(screen.queryByText(/Event dates are not available yet/)).toBeNull();
  fireEvent.change(arrival, { target: { value: "2031-07-02" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saveProfile).toHaveBeenCalledWith({ year: 2031, campYear: { arrivalDate: "2031-07-02" } }),
  );
});
it("still edits travel, unconstrained, when the event has no dates at all", async () => {
  const saveProfile = vi.fn().mockResolvedValue(undefined);
  render(
    <MemberProfileEditor
      initialProfile={details()}
      saveProfile={saveProfile}
      loadProfile={vi.fn().mockResolvedValue(details())}
      year={2031}
      eventDates={{}}
    />,
  );
  const departure = screen.getByLabelText("Departure Date");
  expect(departure).not.toHaveAttribute("min");
  expect(departure).not.toHaveAttribute("max");
  expect(screen.queryByText(/Event dates are not available yet/)).toBeNull();
  fireEvent.change(departure, { target: { value: "2031-07-09" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() =>
    expect(saveProfile).toHaveBeenCalledWith({ year: 2031, campYear: { departureDate: "2031-07-09" } }),
  );
});
