# Decision: Expo push worker on the process-queue drain

## Context

PLA-1182. OneSignal was removed (PLA-532) and the `push` queue consumer became an
ack-drain stub. Waffles mobile needs Expo delivery; device registration already
exists at `/api/member/devices`.

## Decision

- Implement Expo send in `process-queue`’s `push` consumer (not a new Edge Function).
- Require `orgId` on push queue payloads; deactivate `DeviceNotRegistered` tokens.
- Web cutover does not depend on mobile consuming the worker yet.

## Related

- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md) — unchanged; push is logistics/notifications
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [ADR-093](../../docs/decisions/093-expo-push-worker.md)

## Status

- **Created**: 2026-09-16
- **Status**: Accepted
