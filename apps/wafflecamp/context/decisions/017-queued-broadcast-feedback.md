# Decision: Queued broadcast feedback

## Context
PlayaOS custom-audience broadcasts now prepare through a durable queue. A successful submission can report zero sent with a nonzero audience.

## Decision
Preserve the API's explicit queued status in the communications facade and display it in the composer. Emit the existing sent analytics event only for accepted sends. Keep optional status fields compatible with older API responses and the existing published SDK.

## Rationale
Zero sent alone cannot distinguish queued preparation from an empty audience. The backend owns the send lifecycle; the frontend reports its explicit state.

## Alternatives Considered
Inferring queue state from counts would misclassify old responses. Polling from the composer to drive preparation would make delivery depend on an open browser.

## Related
- [Feature: Camp communications](../intent/feature-camp-communications.md)
- [Pattern: Component action props](../knowledge/patterns/component-action-props.md)

## Status
- **Created**: 2026-10-13 (Phase: Build)
- **Status**: Accepted
