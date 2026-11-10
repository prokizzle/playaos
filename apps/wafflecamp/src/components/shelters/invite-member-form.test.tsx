import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShelterInviteCandidate } from "@/lib/shelters/invite-candidates";

import { InviteMemberForm, type InviteMemberFormActions } from "./invite-member-form";

vi.mock("next/image", () => ({
  default: ({ src, alt, ...rest }: { src: string; alt: string; [key: string]: unknown }) => (
    <img src={src} alt={alt} {...rest} />
  ),
}));

const SHELTER_ID = "shelter-1";

function candidate(overrides: Partial<ShelterInviteCandidate> & Pick<ShelterInviteCandidate, "id">) {
  return {
    firstName: "",
    lastName: "",
    displayName: "",
    email: "",
    photoUrl: null,
    gravatarUrl: null,
    ...overrides,
  } satisfies ShelterInviteCandidate;
}

const NICK = candidate({
  id: "nick",
  firstName: "Nick",
  lastName: "Parker",
  displayName: "Nick P.",
  email: "nick.parker@camp.example",
});
const NICOLE = candidate({
  id: "nicole",
  firstName: "Nicole",
  lastName: "Brooks",
  displayName: "Nicole B.",
  email: "nicole.brooks@camp.example",
});
const SAM = candidate({
  id: "sam",
  firstName: "Sam",
  lastName: "Wu",
  displayName: "Sam W.",
  email: "sam.wu@camp.example",
});

function buildActions(overrides: Partial<InviteMemberFormActions> = {}): InviteMemberFormActions {
  return {
    invite: vi.fn(async () => ({ success: true as const, data: undefined })),
    listCandidates: vi.fn(async () => ({ success: true as const, data: [NICK, NICOLE, SAM] })),
    ...overrides,
  };
}

function renderForm(actions: InviteMemberFormActions, existingMemberIds: string[] = []) {
  return render(<InviteMemberForm shelterId={SHELTER_ID} existingMemberIds={existingMemberIds} actions={actions} />);
}

const searchBox = () => screen.getByRole("combobox", { name: /search attending members to invite/i });

/**
 * Option text also carries the avatar's initials fallback, so assert on
 * containment to keep these tests independent of the avatar's markup.
 */
const optionText = () => screen.getAllByRole("option").map((option) => option.textContent ?? "");
const inOrder = (...names: string[]) => names.map((name) => expect.stringContaining(name));

describe("InviteMemberForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads invite candidates for the shelter on mount", async () => {
    const actions = buildActions();
    renderForm(actions);

    await waitFor(() => expect(actions.listCandidates).toHaveBeenCalledWith(SHELTER_ID));
  });

  it("focuses the search box so the owner can type straight away", async () => {
    renderForm(buildActions());

    await waitFor(() => expect(searchBox()).toHaveFocus());
  });

  it("shows each candidate as first name plus last initial with an avatar", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.click(searchBox());

    await screen.findAllByRole("option");
    expect(optionText()).toEqual(inOrder("Nick P.", "Nicole B.", "Sam W."));
    // Initials stand in for the avatar image when no photo/gravatar is set.
    expect(screen.getByText("NP")).toBeInTheDocument();
  });

  it("never renders candidate emails", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.click(searchBox());
    await screen.findAllByRole("option");

    expect(screen.queryByText(/camp\.example/)).not.toBeInTheDocument();
  });

  it("filters the list as the owner types a name", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "brooks");

    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(screen.getByRole("option")).toHaveTextContent("Nicole B.");
  });

  it("keeps the typed text in the input while filtering", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "brooks");

    expect(searchBox()).toHaveValue("brooks");
  });

  it("clears the query when the list is dismissed", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "brooks");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(searchBox()).toHaveValue(""));

    // Reopening shows everyone again — the dismissed query is not still filtering.
    await user.keyboard("{ArrowDown}");
    await screen.findAllByRole("option");
    expect(optionText()).toEqual(inOrder("Nick P.", "Nicole B.", "Sam W."));
  });

  it("matches on a fuzzy email fragment", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "npark");

    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(screen.getByRole("option")).toHaveTextContent("Nick P.");
  });

  it("does not match everyone on the shared email domain", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "ampl");

    expect(await screen.findByText("No attending members match")).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("reports when nothing matches the query", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.type(searchBox(), "zzzz");

    expect(await screen.findByText("No attending members match")).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("excludes members already in the shelter", async () => {
    const user = userEvent.setup();
    renderForm(buildActions(), [NICOLE.id]);

    await user.click(searchBox());

    await screen.findAllByRole("option");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    expect(optionText()).toEqual(inOrder("Nick P.", "Sam W."));
  });

  it("invites the selected member and drops them from the list", async () => {
    const user = userEvent.setup();
    const actions = buildActions();
    renderForm(actions);

    await user.click(searchBox());
    await user.click(await screen.findByRole("option", { name: /Nick P\./ }));

    await waitFor(() => expect(actions.invite).toHaveBeenCalledWith(SHELTER_ID, NICK.id));
    expect(await screen.findByText("Invited Nick P.")).toBeInTheDocument();

    await user.click(searchBox());
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    expect(optionText()).toEqual(inOrder("Nicole B.", "Sam W."));
  });

  it("surfaces a failed invitation and keeps the member selectable", async () => {
    const user = userEvent.setup();
    const actions = buildActions({
      invite: vi.fn<InviteMemberFormActions["invite"]>(async () => ({
        success: false,
        error: "Shelter is at capacity",
        code: "CONFLICT",
      })),
    });
    renderForm(actions);

    await user.click(searchBox());
    await user.click(await screen.findByRole("option", { name: /Nick P\./ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Shelter is at capacity");

    await user.click(searchBox());
    expect(await screen.findByRole("option", { name: /Nick P\./ })).toBeInTheDocument();
  });

  it("surfaces a failure to load candidates and offers a retry", async () => {
    const user = userEvent.setup();
    const listCandidates = vi
      .fn()
      .mockResolvedValueOnce({ success: false as const, error: "Shelter not found" })
      .mockResolvedValue({ success: true as const, data: [NICK] });
    renderForm(buildActions({ listCandidates }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Shelter not found");
    // The failure is recoverable, not a dead end.
    expect(searchBox()).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => expect(listCandidates).toHaveBeenCalledTimes(2));
    await user.click(searchBox());
    expect(await screen.findByRole("option", { name: /Nick P\./ })).toBeInTheDocument();

    // The first attempt's alert must not survive the successful retry.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).not.toBeInTheDocument();
  });

  it("leaves the rest of the page usable while the list is open", async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Close panel</button>
        <InviteMemberForm shelterId={SHELTER_ID} existingMemberIds={[]} actions={buildActions()} />
      </>,
    );

    await user.click(searchBox());
    await screen.findAllByRole("option");

    // Headless UI's default modal behaviour would scroll-lock the document and
    // mark every sibling inert — including the panel's own close button.
    expect(document.documentElement.style.overflow).not.toBe("hidden");
    expect(screen.getByRole("button", { name: "Close panel" })).toBeInTheDocument();
  });

  it("puts nothing but options inside the listbox", async () => {
    const user = userEvent.setup();
    renderForm(buildActions());

    await user.click(searchBox());
    const listbox = await screen.findByRole("listbox");
    for (const child of Array.from(listbox.children)) {
      expect(child).toHaveAttribute("role", "option");
    }

    // With no matches there is no listbox at all, rather than one owning a
    // bare <li> it is not allowed to contain.
    await user.type(searchBox(), "zzzz");
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("No attending members match");
  });

  it("disables the search when there is nobody left to invite", async () => {
    const actions = buildActions({
      listCandidates: vi.fn(async () => ({ success: true as const, data: [] })),
    });
    renderForm(actions);

    expect(await screen.findByText("No attending members are available to invite right now.")).toBeInTheDocument();
    expect(searchBox()).toBeDisabled();
  });
});
