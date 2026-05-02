import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Card } from "./card.js";

function getHeader(container: HTMLElement) {
  // Card root → first child is the header band when title/subtitle/actions
  // are present (see headless Card.tsx: header renders before body).
  return container.querySelector("[data-testid='card'] > div") as HTMLElement | null;
}

describe("Card (ui-default) — headerVariant", () => {
  it("default variant uses flex layout with px-6 py-4 padding", () => {
    const { container } = render(<Card title="Section">body</Card>);
    const header = getHeader(container);
    expect(header).not.toBeNull();
    const cls = header!.className;
    expect(cls).toContain("flex");
    expect(cls).toContain("items-center");
    expect(cls).toContain("justify-between");
    expect(cls).toContain("px-6");
    expect(cls).toContain("py-4");
  });

  it("uniform variant without actions drops the flex layout and uses p-6", () => {
    const { container } = render(
      <Card title="Section" headerVariant="uniform">
        body
      </Card>,
    );
    const header = getHeader(container);
    expect(header).not.toBeNull();
    const cls = header!.className;
    expect(cls).toContain("p-6");
    expect(cls).toMatch(/\bborder-b\b/);
    // No flex layout — a lone heading shouldn't be wedged into a flex row.
    expect(cls).not.toMatch(/\bflex\b/);
    expect(cls).not.toContain("justify-between");
    // And no asymmetric padding tokens leaking through.
    expect(cls).not.toContain("px-6");
    expect(cls).not.toContain("py-4");
  });

  it("uniform variant WITH actions keeps flex layout but uses p-6 padding", () => {
    const { container } = render(
      <Card title="Section" headerVariant="uniform" actions={<button type="button">Act</button>}>
        body
      </Card>,
    );
    const header = getHeader(container);
    expect(header).not.toBeNull();
    const cls = header!.className;
    expect(cls).toContain("flex");
    expect(cls).toContain("justify-between");
    expect(cls).toContain("p-6");
    // Still uniform padding — no asymmetric tokens.
    expect(cls).not.toContain("px-6");
    expect(cls).not.toContain("py-4");
  });

  it("uniform variant with falsy actions (false from `cond && <X/>`) is treated as no actions", () => {
    // Common React pattern: `actions={shouldShow && <Button/>}` — when
    // `shouldShow` is false, `actions` becomes the literal `false`. This
    // should drop the flex layout, same as if no `actions` prop were passed.
    const { container } = render(
      <Card title="Section" headerVariant="uniform" actions={false}>
        body
      </Card>,
    );
    const header = getHeader(container);
    expect(header).not.toBeNull();
    const cls = header!.className;
    expect(cls).toContain("p-6");
    expect(cls).not.toMatch(/\bflex\b/);
    expect(cls).not.toContain("justify-between");
  });

  it("consumer-supplied headerClassName composes after the variant default", () => {
    const { container } = render(
      <Card title="Section" headerVariant="uniform" headerClassName="bg-base-200">
        body
      </Card>,
    );
    const header = getHeader(container);
    expect(header!.className).toContain("p-6");
    expect(header!.className).toContain("bg-base-200");
  });
});
