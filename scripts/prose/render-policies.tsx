import { render } from "@testing-library/react";
import { it } from "vitest";

import PrivacyPage from "../../src/app/(app)/(public)/privacy/page";
import TermsPage from "../../src/app/(app)/(public)/terms/page";
import { mkdirSync, writeFileSync } from "node:fs";

function prose(ui: React.ReactElement): string {
  const root = render(ui).container;
  const out: string[] = [];
  for (const el of root.querySelectorAll("h1, h2, p, li")) {
    const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    out.push(el.tagName === "H1" ? `# ${t}` : el.tagName === "H2" ? `\n## ${t}` : el.tagName === "LI" ? `- ${t}` : t);
  }
  return `${out.join("\n\n")}\n`;
}
it("render", () => {
  const dir = process.env.PROSE_OUT as string;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/privacy.md`, prose(<PrivacyPage />));
  writeFileSync(`${dir}/terms.md`, prose(<TermsPage />));
});
