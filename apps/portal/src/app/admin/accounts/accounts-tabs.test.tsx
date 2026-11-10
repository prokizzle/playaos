import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./delete-profiles", () => ({ deleteProfiles: vi.fn() }));
vi.mock("./duplicates-tab", () => ({ DuplicatesTab: () => null }));
vi.mock("./needs-attention-tab", () => ({ NeedsAttentionTab: () => null }));
vi.mock("./orphans-tab", () => ({ OrphansTab: () => null }));

import { AccountsTabs } from "./accounts-tabs";
import type { DuplicateGroup } from "./detect-duplicates";

function group(normalizedName: string, matchedBy: DuplicateGroup["matchedBy"]): DuplicateGroup {
  return { normalizedName, distance: 0, matchedBy, profiles: [] };
}

function renderTabs(duplicateGroups: DuplicateGroup[]) {
  render(
    <AccountsTabs
      attentionCount={0}
      orphanCount={0}
      duplicateGroups={duplicateGroups}
      attentionProfiles={[]}
      orphans={[]}
      actions={{ sendOrphanInvite: vi.fn(), promoteToActive: null }}
    />,
  );
}

describe("AccountsTabs Duplicates badge (playa-0i3qp.11.77)", () => {
  it("counts every loaded group, email matches included", () => {
    renderTabs([group("jane doe", "name"), group("jane@example.com", "email"), group("amy@example.com", "email")]);

    expect(screen.getByRole("tab", { name: /Duplicates/ })).toHaveTextContent("Duplicates3");
  });

  it("shows no badge when there are no groups", () => {
    renderTabs([]);

    expect(screen.getByRole("tab", { name: /Duplicates/ })).toHaveTextContent(/^Duplicates$/);
  });
});
