import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExecute = vi.fn();
const mockEmbed = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { execute: (...args: unknown[]) => mockExecute(...args) },
}));

vi.mock("./bm-embeddings", () => ({
  embedBmSearchQuery: (...args: unknown[]) => mockEmbed(...args),
  BM_EMBEDDING_MODEL: "openai/text-embedding-3-small",
}));

import { listBmArt, listBmCamps, listBmEvents } from "./bm";
import { BM_EMBEDDING_MODEL } from "./bm-embeddings";

function renderedSql(callIndex = 0): { sql: string; params: unknown[] } {
  const chunk = mockExecute.mock.calls[callIndex]?.[0];
  const q = new PgDialect().sqlToQuery(chunk);
  return { sql: q.sql, params: q.params };
}

const VECTOR = Array.from({ length: 512 }, () => 0.125);

describe("BM hybrid search SQL (PLA-1018)", () => {
  beforeEach(() => {
    mockExecute.mockReset();
    mockEmbed.mockReset();
    mockEmbed.mockResolvedValue(VECTOR);
    mockExecute.mockResolvedValue([]);
  });

  it("joins search_bm_hybrid for events with trimmed query and embedding model", async () => {
    await listBmEvents({ year: 2026, query: "  sunrise yoga  " });
    expect(mockEmbed).toHaveBeenCalledWith("sunrise yoga");
    const { sql, params } = renderedSql();
    expect(sql).toContain("search_bm_hybrid");
    expect(params).toEqual(expect.arrayContaining(["event", 2026, "sunrise yoga", BM_EMBEDDING_MODEL]));
    expect(sql).toMatch(/rank\.score DESC/);
  });

  it("does not call the embedder or hybrid ranker for whitespace-only queries", async () => {
    await listBmEvents({ year: 2026, query: "   \t" });
    expect(mockEmbed).not.toHaveBeenCalled();
    expect(renderedSql().sql).not.toContain("search_bm_hybrid");
  });

  it("passes a NULL vector when query embedding fails so full-text search still runs", async () => {
    mockEmbed.mockResolvedValue(null);
    await listBmCamps({ year: 2026, query: "coffee" });
    const { sql, params } = renderedSql();
    expect(sql).toContain("search_bm_hybrid");
    expect(params).toContain("camp");
    expect(sql).toMatch(/NULL::extensions\.vector\(512\)/);
  });

  it("scopes hybrid search to art listings", async () => {
    await listBmArt({ year: 2026, query: "kinetic" });
    expect(renderedSql().params).toContain("art");
  });

  it("treats a search miss as ok when the year still has rows (not unpublished)", async () => {
    mockExecute.mockReset();
    mockEmbed.mockResolvedValue(VECTOR);
    mockExecute
      .mockResolvedValueOnce([]) // hybrid-filtered page: no rows
      .mockResolvedValueOnce([{ count: 400 }]); // year-wide count

    const result = await listBmEvents({ year: 2026, query: "obscure phrase" });
    expect(result.total).toBe(0);
    expect(result.availability).toEqual({ state: "ok" });
  });
});
