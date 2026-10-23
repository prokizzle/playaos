import { describe, expect, it } from "vitest";

import { ValidationError } from "@/lib/errors/errors";

import { makeContractsDbMock } from "./__test-helpers__/contracts-db-mock";
import {
  decodeSignatureDataUrl,
  MAX_SIGNATURE_DATA_URL_LENGTH,
  MAX_SIGNATURE_SIZE_BYTES,
  resolveContractHtmlContent,
  SIGNATURE_DATA_URL_PREFIX,
} from "./signatures";

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function makePngDataUrl(extraBytes = 0): string {
  const body = Buffer.concat([PNG_HEADER, Buffer.alloc(extraBytes)]);
  return SIGNATURE_DATA_URL_PREFIX + body.toString("base64");
}

describe("decodeSignatureDataUrl", () => {
  it("throws for null input", () => {
    expect(() => decodeSignatureDataUrl(null as unknown as string)).toThrow("Invalid signature format");
  });

  it("throws when data URL prefix is missing", () => {
    expect(() => decodeSignatureDataUrl("data:image/jpeg;base64,abc")).toThrow("Invalid signature format");
  });

  it("throws when base64 payload is empty after prefix", () => {
    expect(() => decodeSignatureDataUrl(SIGNATURE_DATA_URL_PREFIX)).toThrow("Invalid signature format");
  });

  it("throws when base64 payload contains invalid characters", () => {
    expect(() => decodeSignatureDataUrl(`${SIGNATURE_DATA_URL_PREFIX}!!!invalid!!!`)).toThrow(
      "Invalid signature format",
    );
  });

  it("throws when estimated decoded size exceeds max", () => {
    // Build a base64 string whose estimated decoded size is > 512 KB
    // Each 4 base64 chars decode to 3 bytes, so we need > 512000 * 4/3 chars
    const oversize = "A".repeat(Math.ceil((MAX_SIGNATURE_SIZE_BYTES / 3) * 4) + 4);
    expect(() => decodeSignatureDataUrl(`${SIGNATURE_DATA_URL_PREFIX}${oversize}`)).toThrow(
      "Signature image too large",
    );
  });

  it("throws when buffer does not start with PNG signature", () => {
    const notPng = Buffer.from("this is not a png file");
    const url = `${SIGNATURE_DATA_URL_PREFIX}${notPng.toString("base64")}`;
    expect(() => decodeSignatureDataUrl(url)).toThrow("Invalid signature format");
  });

  it("returns buffer for a valid minimal PNG data URL", () => {
    const url = makePngDataUrl();
    const result = decodeSignatureDataUrl(url);
    expect(result).toBeInstanceOf(Buffer);
    expect(result.subarray(0, 8)).toEqual(PNG_HEADER);
  });

  it("strips whitespace from base64 payload before checking", () => {
    const url = `${SIGNATURE_DATA_URL_PREFIX}${makePngDataUrl().slice(SIGNATURE_DATA_URL_PREFIX.length)}  `;
    // Should still parse successfully (trim() is applied internally)
    const result = decodeSignatureDataUrl(url);
    expect(result).toBeInstanceOf(Buffer);
  });
});

describe("MAX_SIGNATURE_DATA_URL_LENGTH constant", () => {
  it("is at least as long as the prefix", () => {
    expect(MAX_SIGNATURE_DATA_URL_LENGTH).toBeGreaterThan(SIGNATURE_DATA_URL_PREFIX.length);
  });

  it("is derived from MAX_SIGNATURE_SIZE_BYTES", () => {
    // 512 KB base64-encoded ≈ 682 KB + prefix
    expect(MAX_SIGNATURE_DATA_URL_LENGTH).toBeLessThan(SIGNATURE_DATA_URL_PREFIX.length + MAX_SIGNATURE_SIZE_BYTES * 2);
  });
});

describe("resolveContractHtmlContent", () => {
  const makeDbClient = (handlers: Parameters<typeof makeContractsDbMock>[0]) =>
    makeContractsDbMock(handlers, "eq") as unknown as Parameters<typeof resolveContractHtmlContent>[0];

  const baseDoc = {
    id: "doc-1",
    name: "Camp Contract",
    html_content: null,
    file_path: null,
    external_url: null,
  };

  it("returns inline html_content as-is when present", async () => {
    const dbClient = makeDbClient({});
    const result = await resolveContractHtmlContent(
      dbClient,
      { ...baseDoc, html_content: "<p>Inline contract</p>" },
      "user-1",
    );
    expect(result).toBe("<p>Inline contract</p>");
    expect(dbClient.from).not.toHaveBeenCalled();
  });

  it("returns null without querying when document has a file_path", async () => {
    const dbClient = makeDbClient({});
    const result = await resolveContractHtmlContent(dbClient, { ...baseDoc, file_path: "2026/contract.pdf" }, "user-1");
    expect(result).toBeNull();
    expect(dbClient.from).not.toHaveBeenCalled();
  });

  it("returns null without querying when document has an external_url", async () => {
    const dbClient = makeDbClient({});
    const result = await resolveContractHtmlContent(
      dbClient,
      { ...baseDoc, external_url: "https://example.com/contract" },
      "user-1",
    );
    expect(result).toBeNull();
    expect(dbClient.from).not.toHaveBeenCalled();
  });

  it("renders contract_sections + letterhead into html when document is section-based", async () => {
    const dbClient = makeDbClient({
      sections: {
        data: [
          { document_id: "doc-1", title: "Intro", body_html: "<p>Welcome</p>", sort_order: 0 },
          { document_id: "doc-1", title: "Terms", body_html: "<p>Be cool</p>", sort_order: 1 },
        ],
        error: null,
      },
      config: {
        data: {
          camp_name: "Waffles & House",
          legal_entity: "Big Imagination LLC",
          logo_path: null,
          address_lines: [],
          contract_footer_text: null,
        },
        error: null,
      },
    });
    const result = await resolveContractHtmlContent(dbClient, baseDoc, "user-1");
    expect(result).toContain("Camp Contract");
    expect(result).toContain("Welcome");
    expect(result).toContain("Be cool");
    expect(result).toContain("Big Imagination LLC");
  });

  it("throws ValidationError when section-based contract has no sections", async () => {
    const dbClient = makeDbClient({
      sections: { data: [], error: null },
      config: { data: null, error: null },
    });
    await expect(resolveContractHtmlContent(dbClient, baseDoc, "user-1")).rejects.toBeInstanceOf(ValidationError);
  });

  it("throws when sections query fails (RLS regression sentinel)", async () => {
    const dbClient = makeDbClient({
      sections: { data: null, error: { message: "permission denied" } },
      config: { data: null, error: null },
    });
    await expect(resolveContractHtmlContent(dbClient, baseDoc, "user-1")).rejects.toThrow(/contract sections/i);
  });
});
