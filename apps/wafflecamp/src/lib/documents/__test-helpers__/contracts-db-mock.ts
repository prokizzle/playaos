import { vi } from "vitest";

interface BuilderHandlers {
  readonly sections?: { data?: unknown; error?: unknown };
  readonly config?: { data?: unknown; error?: unknown };
}

/**
 * Mock Supabase client used by tests that exercise the contract_sections /
 * app_config fetch (resolveContractHtmlContent and loadContractSectionsForDocuments).
 *
 * `matcher` selects the chained method the production code uses:
 *   "eq" — single-document path (resolveContractHtmlContent)
 *   "in" — multi-document path (loadContractSectionsForDocuments)
 */
export function makeContractsDbMock(handlers: BuilderHandlers = {}, matcher: "eq" | "in" = "in") {
  const sectionsBuilder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue(handlers.sections ?? { data: [], error: null }),
  };
  const configBuilder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(handlers.config ?? { data: null, error: null }),
  };

  // The matcher param is purely documentation — both `.eq` and `.in` are
  // present on sectionsBuilder so callers using either chain succeed.
  void matcher;

  return {
    from: vi.fn((table: string) => {
      if (table === "contract_sections") return sectionsBuilder;
      if (table === "app_config") return configBuilder;
      throw new Error(`Unexpected table ${table}`);
    }),
  };
}
