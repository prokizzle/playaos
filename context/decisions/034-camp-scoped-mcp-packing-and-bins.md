# Decision: Build camp-scoped MCP packing and bins tools

## Context

PLA-1209. Waffles ChatGPT MCP (`waffles-camp-packing`) exposed camp packing and
bins over OAuth. PlayaOS `/mcp` already had personal packing tools and other
camp tools (`playaos_my_camps`, members, shifts, approve) via per-call `orgSlug`,
but not camp packing or bins. Migration docs had recorded the Waffles MCP as a
drop.

## Decision

- **Build** `playaos_camp_packing_list` and `playaos_camp_bins` on hosted `/mcp`.
- Gate both with `withOrgAccount` (membership + wrong-org deny). Packing list
  passes the resolved `orgId` into `getResolvedPackingList`; bins list the
  caller's packing containers (Waffles `pack_bins` → PlayaOS containers).
- Do **not** add org claims to the OAuth token (ADR-057/058 stand).
- Cutover user notice depends on the PLA-1173 OAuth precheck inventory — not
  this decision alone.

## Related

- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Decision: MCP and Agent Access](011-mcp-agent-access.md)
- [Decision: Packing item placements](017-packing-item-placements.md)
- [ADR-092](../../docs/decisions/092-camp-scoped-mcp-packing-and-bins.md)
- [ADR-057](../../docs/decisions/057-mcp-oauth-slice2-camp-admin.md)
- [ADR-058](../../docs/decisions/058-mcp-oauth-dcr-client-presence-binding.md)

## Status

- **Created**: 2026-09-16
- **Status**: Accepted
