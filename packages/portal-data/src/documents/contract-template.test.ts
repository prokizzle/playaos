import { describe, expect, it } from "vitest";

import { renderContractHtml } from "./contract-template";

const defaultTemplate = {
  campName: "Waffles & House",
  legalEntity: "Waffles & House LLC",
  logoUrl: null,
  addressLines: ["123 Camp Road", "Black Rock City, NV"],
  footerText: "Questions? Email camp@wafflecamp.com",
};

describe("renderContractHtml", () => {
  it("renders letterhead with camp name and legal entity", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Test Contract",
      sections: [],
    });
    expect(html).toContain("Waffles &amp; House");
    expect(html).toContain("Waffles &amp; House LLC");
  });

  it("renders address lines", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Test Contract",
      sections: [],
    });
    expect(html).toContain("123 Camp Road");
    expect(html).toContain("Black Rock City, NV");
  });

  it("renders document title as h1", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "2026 Liability Waiver",
      sections: [],
    });
    expect(html).toContain("<h1");
    expect(html).toContain("2026 Liability Waiver");
  });

  it("renders sections with titles as h2 and sanitized body", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [
        { id: "s1", title: "Liability Release", bodyHtml: "<p>You agree to...</p>", sortOrder: 0 },
        { id: "s2", title: "Medical Auth", bodyHtml: "<p>I authorize...</p>", sortOrder: 1 },
      ],
    });
    expect(html).toContain("<h2");
    expect(html).toContain("Liability Release");
    expect(html).toContain("Medical Auth");
    expect(html).toContain("You agree to...");
    expect(html).toContain("I authorize...");
  });

  it("renders sections in sortOrder", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [
        { id: "s2", title: "Second", bodyHtml: "<p>B</p>", sortOrder: 1 },
        { id: "s1", title: "First", bodyHtml: "<p>A</p>", sortOrder: 0 },
      ],
    });
    const firstIdx = html.indexOf("First");
    const secondIdx = html.indexOf("Second");
    expect(firstIdx).toBeLessThan(secondIdx);
  });

  it("sanitizes section body HTML (strips scripts)", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [{ id: "s1", title: "Test", bodyHtml: '<p>Safe</p><script>alert("xss")</script>', sortOrder: 0 }],
    });
    expect(html).toContain("Safe");
    expect(html).not.toContain("<script");
  });

  it("includes signature-section placeholder", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });
    expect(html).toContain("signature-section");
    expect(html).toContain("Signature");
    expect(html).toContain("Legal Name");
    expect(html).toContain("Date");
  });

  it("renders footer text when provided", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });
    expect(html).toContain("Questions? Email camp@wafflecamp.com");
  });

  it("omits footer when footerText is null", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, footerText: null },
      documentName: "Contract",
      sections: [],
    });
    // No footer div should be rendered
    expect(html).not.toContain("contract-footer");
  });

  it("includes logo img when logoUrl is provided", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, logoUrl: "https://example.com/logo.png" },
      documentName: "Contract",
      sections: [],
    });
    expect(html).toContain("<img");
    expect(html).toContain("https://example.com/logo.png");
  });

  it("omits logo img when logoUrl is null", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });
    expect(html).not.toContain("<img");
  });

  it("omits address block when addressLines is empty", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, addressLines: [] },
      documentName: "Contract",
      sections: [],
    });
    expect(html).toContain("Waffles &amp; House");
    expect(html).not.toContain("123 Camp Road");
  });

  it("escapes HTML entities in template text fields", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, campName: "Camp <script>evil</script>" },
      documentName: "Contract",
      sections: [],
    });
    expect(html).not.toContain("<script>evil</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
