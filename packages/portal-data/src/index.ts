// Sub-path imports are the primary API (ADR-065):
// @playa-os/portal-data/queries, /contracts, /applications, etc.
// Leaf host/role helpers live in @playa-os/shared — do not duplicate them here.
// Only add top-level re-exports when consumers need the flat namespace.
export {};
