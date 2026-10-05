# Decision: Generated Developer Documentation

[ADR-099](../../docs/decisions/099-generated-developer-documentation.md) generates the API reference, resource navigation and scope table from existing contracts, and shares coding-agent instructions between marketing, the platform, docs and the public setup skill. The original Mintlify output remains the contract and generation source; first-party publication moved to Fumadocs under [ADR-100](../../docs/decisions/100-first-party-developer-documentation.md).

New org keys stay in the creating page's memory and flow directly into setup; OAuth provisioning returns both the matching client ID and secret. Previously created raw secrets are not retrieved.

- [Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [AI Agent Access](../intent/feature-ai-agent-access.md)
