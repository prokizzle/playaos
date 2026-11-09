import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
const inviteUser = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ inviteUser }));

import { AddMemberModal } from "./add-member-modal";

afterEach(cleanup);

/**
 * An invite records attendance only for the annual year the page rendered (ADR-132,
 * playa-0i3qp.11.2.20). On an event the field is not offered: joining an event is participation
 * lifecycle work (playa-0i3qp.11.5.3).
 */
describe("AddMemberModal attendance", () => {
  it("offers attendance on the annual path", () => {
    render(<AddMemberModal annualScopeToken="annual:2031" />);

    expect(screen.getByLabelText("Attending")).toBeInTheDocument();
  });

  it("offers no attendance on an event", () => {
    render(<AddMemberModal annualScopeToken={null} />);

    expect(screen.queryByLabelText("Attending")).not.toBeInTheDocument();
  });
});
