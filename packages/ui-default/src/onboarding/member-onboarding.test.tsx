import type { MemberBootstrap } from "@playaos/api-client";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("./documents/sign-dialog", () => ({
  SignDialog: vi.fn(
    ({
      actions,
      document,
    }: {
      actions: { sign: (id: string, data: string, name: string) => Promise<unknown> };
      document: { id: string; content: { kind: string; externalUrl?: string } };
    }) => (
      <button type="button" onClick={() => void actions.sign(document.id, "data:image/png;base64,test", "Test Member")}>
        Confirm signature
      </button>
    ),
  ),
}));

import { SignDialog } from "./documents/sign-dialog";
import { MemberOnboarding, type MemberOnboardingActions } from "./member-onboarding";

function snapshot(nextGate: "attendance" | "account" | "documents" | "profile" | "shelter" | null): MemberBootstrap {
  return {
    year: 2027,
    eventId: "event-a",
    profile: {
      id: "self",
      name: "Test Member",
      email: "test@example.com",
      role: "member",
      isDeveloper: false,
      firstName: "Test",
      lastName: "Member",
      phone: "555",
      emergencyContactName: "Friend",
      emergencyContactPhone: "556",
      dietaryRestrictions: ["none"],
      tshirtSize: "M",
      profilePhotoPath: null,
      onboardingPasswordDone: true,
      playaName: null,
      homeCity: null,
      bio: null,
      referralCode: null,
      otherAllergies: null,
      hasEpipen: false,
    },
    campYear: { attendanceResponse: "attending", transportMode: "rv", shelterWizardDone: false },
    confirmedShelterAssignment: null,
    unsignedDocuments: [
      { id: "contract", name: "Agreement", description: null, content: "Terms", filePath: null, externalUrl: null },
    ],
    gates: {
      year: 2027,
      eventId: "event-a",
      nextGate,
      remainingCount: nextGate ? 1 : 0,
      totalCount: 5,
      steps: nextGate
        ? [
            {
              id: nextGate,
              status: "pending",
              skippable: nextGate === "account",
              requirements: [{ id: "name", complete: false }],
            },
          ]
        : [],
    },
  };
}
const ok = () => Promise.resolve({ success: true as const, data: undefined });
function actions(): MemberOnboardingActions {
  return {
    acknowledgeAccount: vi.fn(ok),
    setAttendanceResponse: vi.fn(ok),
    updateRequiredFields: vi.fn(ok),
    signDocument: vi.fn(async () => ({ success: true as const, data: { signatureId: "sig" } })),
    getDocumentDownloadUrl: vi.fn(async () => ({
      success: true as const,
      data: { url: "https://files.example/doc.pdf" },
    })),
    shelter: {
      markShelterWizardDone: vi.fn(ok),
      createShelterAndMarkWizardDone: vi.fn(async () => ({ success: true as const, data: { shareUrl: null } })),
      createRvShelterAndMarkWizardDone: vi.fn(async () => ({
        success: true as const,
        data: { shareUrl: null, shelterId: "shelter" },
      })),
      searchMembers: vi.fn(async () => []),
      searchShelters: vi.fn(async () => []),
      requestJoinShelter: vi.fn(ok),
      requestPayerShelter: vi.fn(async () => ({ success: true as const, data: { existingShelterId: null } })),
      getPendingPayerRequests: vi.fn(async () => []),
      resolvePendingPayerRequests: vi.fn(ok),
    },
  };
}
beforeEach(() => vi.clearAllMocks());

it("renders the API-selected gate even when client fields appear complete", () => {
  render(<MemberOnboarding initialSnapshot={snapshot("profile")} loadSnapshot={vi.fn()} actions={actions()} />);
  expect(screen.getByLabelText("First Name")).toBeDefined();
  expect(screen.getByText("1 step remaining")).toBeDefined();
});
it("supports camp artwork, copy, header slots and class overrides", () => {
  render(
    <MemberOnboarding
      initialSnapshot={snapshot("account")}
      loadSnapshot={vi.fn()}
      actions={actions()}
      appearance={{
        campName: "Waffles",
        titles: { account: "A little account magic" },
        artwork: { account: <span>Waffles mascot</span> },
        classNames: { root: "waffles-gates" },
      }}
      header={<span>Camp account menu</span>}
    />,
  );
  expect(screen.getByRole("heading", { name: "A little account magic" })).toBeDefined();
  expect(screen.getByText("Waffles mascot")).toBeDefined();
  expect(screen.getByText("Camp account menu")).toBeDefined();
  expect(document.querySelector(".waffles-gates")).not.toBeNull();
});
it("infers final document completion from a fresh API snapshot", async () => {
  const a = actions();
  const load = vi.fn().mockResolvedValue(snapshot("profile"));
  render(<MemberOnboarding initialSnapshot={snapshot("documents")} loadSnapshot={load} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: /^sign$/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(screen.getByLabelText("First Name")).toBeDefined());
  expect(a.signDocument).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledOnce();
});
it("keeps a failed save on the same gate", async () => {
  const a = actions();
  a.acknowledgeAccount = vi.fn(async () => ({ success: false as const, error: "Not saved" }));
  const load = vi.fn();
  render(<MemberOnboarding initialSnapshot={snapshot("account")} loadSnapshot={load} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
  await waitFor(() => expect(screen.getByText("Not saved")).toBeDefined());
  expect(load).not.toHaveBeenCalled();
});
it("notifies the host only after the API reports no remaining gate", async () => {
  const ready = vi.fn();
  const load = vi.fn().mockResolvedValue(snapshot(null));
  render(
    <MemberOnboarding initialSnapshot={snapshot("account")} loadSnapshot={load} actions={actions()} onReady={ready} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
  await waitFor(() => expect(ready).toHaveBeenCalledOnce());
  expect(screen.getByText("You're ready")).toBeDefined();
});

it("retries a failed progress read without repeating a saved signature", async () => {
  const a = actions();
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce(snapshot("profile"));
  render(<MemberOnboarding initialSnapshot={snapshot("documents")} loadSnapshot={load} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: /^sign$/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry progress" })).toBeDefined());
  expect(a.signDocument).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Retry progress" }));
  await waitFor(() => expect(screen.getByLabelText("First Name")).toBeDefined());
  expect(a.signDocument).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledTimes(2);
});

it("shows the API's complete document total when unsigned documents have shrunk", () => {
  const data = snapshot("documents");
  data.gates.steps[0].requirements = [
    { id: "already-signed", complete: true },
    { id: "doc", complete: false },
  ];
  render(<MemberOnboarding initialSnapshot={data} loadSnapshot={vi.fn()} actions={actions()} />);
  expect(screen.getByText("1 of 2 signed")).toBeDefined();
});

it("passes an external-only document to the legal preview", () => {
  const data = snapshot("documents");
  data.unsignedDocuments[0] = {
    ...data.unsignedDocuments[0],
    content: null,
    filePath: null,
    externalUrl: "https://terms.example/waiver",
  };
  render(<MemberOnboarding initialSnapshot={data} loadSnapshot={vi.fn()} actions={actions()} />);
  fireEvent.click(screen.getByRole("button", { name: /^sign$/i }));
  expect(vi.mocked(SignDialog).mock.calls.at(-1)?.[0].document.content).toEqual({
    kind: "external",
    externalUrl: "https://terms.example/waiver",
  });
});
it("keeps a saved signed copy reachable after the API advances to another gate", async () => {
  const a = actions();
  a.getSignedCopyUrl = vi.fn().mockResolvedValue({ success: true, data: { url: "https://files.example/signed.pdf" } });
  render(
    <MemberOnboarding
      initialSnapshot={snapshot("documents")}
      loadSnapshot={async () => snapshot("profile")}
      actions={a}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^sign$/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(screen.getByLabelText("First Name")).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Download signed copy of Agreement" }));
  await waitFor(() =>
    expect(screen.getByRole("link", { name: "Open signed copy of Agreement" })).toHaveAttribute(
      "href",
      "https://files.example/signed.pdf",
    ),
  );
  expect(a.getSignedCopyUrl).toHaveBeenCalledWith("sig");
});

it("retains the current workflow across server-ready props until the API refresh confirms completion", async () => {
  const a = actions();
  const load = vi.fn().mockResolvedValue(snapshot(null));
  const { rerender } = render(
    <MemberOnboarding initialSnapshot={snapshot("account")} loadSnapshot={load} actions={a} />,
  );
  rerender(
    <MemberOnboarding
      initialSnapshot={snapshot(null)}
      loadSnapshot={load}
      actions={a}
      readyContent={<div>Full camp portal</div>}
    />,
  );
  expect(screen.getByRole("button", { name: /^continue$/i })).toBeDefined();
  expect(screen.queryByText("Full camp portal")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
  await waitFor(() => expect(screen.getByText("Full camp portal")).toBeDefined());
  expect(screen.queryByText("0 steps remaining")).toBeNull();
});

it("confirms new server-required preparation with the API rather than retaining an old ready view", async () => {
  const load = vi.fn().mockResolvedValue(snapshot("profile"));
  const a = actions();
  const { rerender } = render(
    <MemberOnboarding
      initialSnapshot={snapshot(null)}
      loadSnapshot={load}
      actions={a}
      readyContent={<div>Full camp portal</div>}
    />,
  );
  rerender(<MemberOnboarding initialSnapshot={snapshot("profile")} loadSnapshot={load} actions={a} />);
  await waitFor(() => expect(screen.getByLabelText("First Name")).toBeDefined());
  expect(load).toHaveBeenCalledOnce();
  expect(screen.queryByText("Full camp portal")).toBeNull();
});

it("does not repeat a completion read just because the initial server snapshot was pending", async () => {
  const load = vi.fn().mockResolvedValue(snapshot(null));
  const ready = vi.fn();
  render(
    <MemberOnboarding initialSnapshot={snapshot("account")} loadSnapshot={load} actions={actions()} onReady={ready} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
  await waitFor(() => expect(ready).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledOnce();
  expect(ready).toHaveBeenCalledOnce();
});

it("keeps the standalone main default and supports an embedded section without changing content styling", () => {
  const props = { initialSnapshot: snapshot("account"), loadSnapshot: vi.fn(), actions: actions() };
  const { rerender } = render(<MemberOnboarding {...props} />);
  expect(screen.getAllByRole("main")).toHaveLength(1);
  const classes = screen.getByRole("main").className;
  rerender(
    <main>
      <MemberOnboarding {...props} embedded />
    </main>,
  );
  expect(screen.getAllByRole("main")).toHaveLength(1);
  const content = screen.getByText("1 step remaining").parentElement;
  expect(content?.tagName).toBe("SECTION");
  expect(content?.className).toBe(classes);
});

function profileGate(
  requirements: { id: string; complete: boolean }[],
  stored: Pick<MemberBootstrap["profile"], "dietaryRestrictions" | "tshirtSize"> = {
    dietaryRestrictions: null,
    tshirtSize: null,
  },
): MemberBootstrap {
  const data = snapshot("profile");
  return {
    ...data,
    profile: { ...data.profile, ...stored },
    gates: { ...data.gates, steps: [{ id: "profile", status: "pending", skippable: false, requirements }] },
  };
}

it("leaves dietary and shirt size out of a nonprofit save so a stored null stays null", async () => {
  const gateActions = actions();
  render(
    <MemberOnboarding
      initialSnapshot={profileGate([
        { id: "name", complete: false },
        { id: "phone", complete: true },
      ])}
      loadSnapshot={vi.fn().mockResolvedValue(snapshot(null))}
      actions={gateActions}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save & Continue" }));
  await waitFor(() => expect(gateActions.updateRequiredFields).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(gateActions.updateRequiredFields).mock.calls[0]?.[0];
  expect(payload).toMatchObject({ first_name: "Test", last_name: "Member" });
  expect(payload).not.toHaveProperty("dietary_restrictions");
  expect(payload).not.toHaveProperty("tshirt_size");
});

it("sends dietary and shirt size when the event's gate asks for them", async () => {
  const gateActions = actions();
  render(
    <MemberOnboarding
      initialSnapshot={profileGate(
        [
          { id: "dietary_restrictions", complete: false },
          { id: "tshirt_size", complete: false },
        ],
        { dietaryRestrictions: ["vegan"], tshirtSize: "M" },
      )}
      loadSnapshot={vi.fn().mockResolvedValue(snapshot(null))}
      actions={gateActions}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save & Continue" }));
  await waitFor(() => expect(gateActions.updateRequiredFields).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(gateActions.updateRequiredFields).mock.calls[0]?.[0];
  expect(payload).toMatchObject({ dietary_restrictions: ["vegan"], tshirt_size: "M" });
});

it("signs for the event of the snapshot on screen, not the one it first rendered", async () => {
  const a = actions();
  const later = { ...snapshot("documents"), eventId: "event-b" };
  const load = vi.fn().mockResolvedValueOnce(later).mockResolvedValue(snapshot("profile"));
  render(<MemberOnboarding initialSnapshot={snapshot("account")} loadSnapshot={load} actions={a} />);
  fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^sign$/i })).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: /^sign$/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(a.signDocument).toHaveBeenCalledOnce());
  expect(a.signDocument).toHaveBeenCalledWith("contract", "data:image/png;base64,test", "Test Member", {
    eventId: "event-b",
  });
});
