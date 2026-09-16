# ADR-092: Build camp-scoped MCP packing and bins tools (PLA-1209)

**Status**: Accepted
**Date**: 2026-09-16
**Context**: Waffles-admin served a ChatGPT MCP server (`waffles-camp-packing`) at `/api/mcp` that exposed camp packing and pack bins over the Waffles OAuth server. Migration plans marked that surface as "drop — playa-os ships its own MCP server", but PlayaOS `/mcp` only had personal packing tools (`playaos_my_packing_list`, containers) and camp tools for members/shifts/approval — not camp packing or bins. PLA-1209 asked for an explicit build-or-drop decision and, if building, ChatGPT-reachable camp packing + bins with a wrong-org deny test.

## Decision

**Build** camp-scoped packing and bins tools on the existing hosted `/mcp` path. Do **not** revive a separate Waffles MCP server or put org claims on the OAuth token.

1. **`playaos_camp_packing_list`** — `withOrgAccount` + `getResolvedPackingList({ orgId, supabaseUserId, year, shelter })`. Membership is the gate (same as portal `/member/packing`); there is no Packing CASL subject.
2. **`playaos_camp_bins`** — `withOrgAccount` + `listContainersWithCounts`. Waffles `pack_bins` map to PlayaOS packing containers (account-owned bags/totes). `orgSlug` still runs the membership deny so a wrong camp never returns data.
3. **No token org claim.** Reuse ADR-057/058: org-less client-presence token + per-call `orgSlug`.
4. **User notice before cutover** is gated on the PLA-1173 OAuth-client precheck inventory (last 90 days of Waffles `auth.oauth_clients` / `auth.oauth_authorizations`). This ADR does not send a notice itself.

## Consequences

- Connector descriptors and the packing MCP guide list the new tools.
- Personal `playaos_my_packing_list` stays `orgId: null` and never guesses a camp.
- Inventory locations/items remain on `/api/v1` (`inventory:read`); they are not renamed "bins" here.

## Alternatives considered

- **Accept the drop** and notify users — rejected; camp packing is reachable in the portal and the resolver already supports `orgId`; only the MCP surface was missing.
- **Org claim on the OAuth token** — rejected; conflicts with ADR-058 DCR client-presence binding and the existing camp-tool pattern.
