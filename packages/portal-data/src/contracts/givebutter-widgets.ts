/**
 * Givebutter Widget Contracts
 *
 * Enforces business rules around widget configuration and resolution. This
 * module is the stable public entry point — it re-exports the tier-key
 * vocabulary/helpers (`./givebutter-widget-keys`) and the resolver
 * (`./givebutter-widget-resolve`) so existing imports from
 * `.../contracts/givebutter-widgets` keep resolving every symbol.
 *
 * Widget Categories:
 *   - dues: One widget per dues tier (base, standard, supporter, patron) + "default" fallback
 *   - rv_addon: One widget per RV amperage (30, 50) + "all" fallback
 *   - donation: A single extra-donation widget ("default" key)
 *
 * Resolution Strategy:
 *   1. Look for widget matching exact (category, tier_key, year, is_active)
 *   2. Fall back to "default" or "all" key for that category
 *   3. Return null (no widget configured for this camp)
 */

export * from "./givebutter-widget-keys";
export * from "./givebutter-widget-resolve";
