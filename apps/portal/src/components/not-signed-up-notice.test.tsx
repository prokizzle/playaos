import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotSignedUpNotice } from "./not-signed-up-notice";

describe("NotSignedUpNotice (playa-0i3qp.11.124)", () => {
  it("is a non-blocking status that links to the member events page", () => {
    const html = renderToStaticMarkup(<NotSignedUpNotice />);

    expect(html).toContain('role="status"');
    expect(html).toContain("You are not signed up for an event this year yet.");
    expect(html).toContain('href="/member/events"');
  });
});
