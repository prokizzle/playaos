import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { SignDialog } from "./sign-dialog";
import type { DocumentContent } from "./types";

vi.mock("../flow-context", () => ({ useOnboardingNavigation: () => ({ reportError: vi.fn() }) }));
it.each<{ content: DocumentContent; name: string }>([
  { content: { kind: "none" }, name: "Sign document" },
  { content: { kind: "html", htmlContent: "<p>Agreement terms</p>" }, name: "Sign: Agreement" },
])("labels the $content.kind dialog from its visible heading", ({ content, name }) => {
  const { container } = render(
    <SignDialog
      document={{ id: "doc", name: "Agreement", description: null, content }}
      open={false}
      onOpenChange={vi.fn()}
      readOnly
    />,
  );
  container.querySelector("dialog")?.setAttribute("open", "");
  expect(screen.getByRole("dialog", { name })).toBeDefined();
});
