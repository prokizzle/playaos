import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MergeWizard } from "./merge-wizard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/playaos/backend-context", () => ({ usePlayaosBackend: () => "playaos" }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = vi.fn();
});
describe("camp-only account merge", () => {
  it("shows the actual scope and does not promise sign-in identity transfers", () => {
    const profile = {
      id: "a",
      firstName: "Camper",
      lastName: "One",
      email: "a@test.invalid",
      role: "member",
      status: "active",
      provider: "google",
      lastSignIn: null,
      createdAt: "2026-10-08",
      applicationCount: 1,
      campYearCount: 1,
    };
    render(
      <MergeWizard
        group={{ confidence: "high", profiles: [profile, { ...profile, id: "b", email: "b@test.invalid" }] }}
        onClose={vi.fn()}
        actions={{ mergeAccounts: vi.fn() }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText(/Only this camp's profiles and records are merged/)).toBeInTheDocument();
    expect(screen.queryByText(/identity to primary account/)).not.toBeInTheDocument();
    expect(screen.queryByText("Delete duplicate profile and auth user")).not.toBeInTheDocument();
    expect(screen.getByText(/Transfer 1 camp application/)).toBeInTheDocument();
  });
});
