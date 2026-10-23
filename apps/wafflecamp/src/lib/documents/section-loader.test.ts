import { describe, expect, it } from "vitest";

import { makeContractsDbMock } from "./__test-helpers__/contracts-db-mock";
import { loadContractSectionsForDocuments } from "./section-loader";

function makeDbClient(handlers: Parameters<typeof makeContractsDbMock>[0]) {
  return makeContractsDbMock(handlers, "in") as unknown as Parameters<typeof loadContractSectionsForDocuments>[0];
}

const sectionDoc = {
  id: "doc-1",
  html_content: null,
  file_path: null,
  external_url: null,
};
const fileDoc = {
  id: "doc-2",
  html_content: null,
  file_path: "2026/foo.pdf",
  external_url: null,
};
const inlineDoc = {
  id: "doc-3",
  html_content: "<p>inline</p>",
  file_path: null,
  external_url: null,
};
const ctx = { userId: "user-1", actionPrefix: "TestArea" };

describe("loadContractSectionsForDocuments", () => {
  it("skips the sections fetch entirely when no document depends on it", async () => {
    const dbClient = makeDbClient({});
    const result = await loadContractSectionsForDocuments(dbClient, [fileDoc, inlineDoc], ctx);
    expect(result.sectionsByDoc.size).toBe(0);
    expect(result.docsRequiringSections).toEqual([]);
    expect(dbClient.from).not.toHaveBeenCalled();
  });

  it("fetches and maps sections only for section-based docs", async () => {
    const dbClient = makeDbClient({
      sections: {
        data: [
          { document_id: "doc-1", title: "Intro", body_html: "<p>Hi</p>", sort_order: 0 },
          { document_id: "doc-1", title: "Terms", body_html: "<p>Tos</p>", sort_order: 1 },
        ],
        error: null,
      },
      config: {
        data: {
          camp_name: "Camp",
          legal_entity: "Camp LLC",
          logo_path: null,
          address_lines: ["123"],
          contract_footer_text: "footer",
        },
        error: null,
      },
    });

    const result = await loadContractSectionsForDocuments(dbClient, [sectionDoc, fileDoc, inlineDoc], ctx);
    expect(result.docsRequiringSections.map((d) => d.id)).toEqual(["doc-1"]);
    expect(result.sectionsByDoc.get("doc-1")).toHaveLength(2);
    expect(result.template.campName).toBe("Camp");
    expect(result.template.footerText).toBe("footer");
  });

  it("throws when contract_sections fetch fails (RLS sentinel)", async () => {
    const dbClient = makeDbClient({
      sections: { data: null, error: { message: "permission denied" } },
    });
    await expect(loadContractSectionsForDocuments(dbClient, [sectionDoc], ctx)).rejects.toThrow(/contract sections/i);
  });

  it("throws when a section-based doc has no rows in contract_sections", async () => {
    const dbClient = makeDbClient({
      sections: { data: [], error: null },
      config: { data: null, error: null },
    });
    await expect(loadContractSectionsForDocuments(dbClient, [sectionDoc], ctx)).rejects.toThrow(/contract content/i);
  });

  it("treats whitespace-only html_content as missing (forces section-based path)", async () => {
    const dbClient = makeDbClient({
      sections: { data: [], error: null },
    });
    await expect(
      loadContractSectionsForDocuments(dbClient, [{ ...sectionDoc, html_content: "   " }], ctx),
    ).rejects.toThrow(/contract content/i);
  });

  it("uses default template fallbacks when app_config is null", async () => {
    const dbClient = makeDbClient({
      sections: {
        data: [{ document_id: "doc-1", title: "T", body_html: "<p>B</p>", sort_order: 0 }],
        error: null,
      },
      config: { data: null, error: null },
    });

    const result = await loadContractSectionsForDocuments(dbClient, [sectionDoc], ctx);
    expect(result.template.campName).toBe("Waffles & House");
    expect(result.template.legalEntity).toBe("Waffles & House LLC");
    expect(result.template.addressLines).toEqual([]);
  });
});
