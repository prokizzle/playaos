# Pattern: Foreground/background subscription cleanup

## Description
Use the shared realtime wrapper to release native resources on background and recreate a healthy channel on foreground.

## When to Use
Adding a Supabase realtime listener for notifications or payment changes.

## Pattern
Pass null to disable a channel without identity. Attach listeners in setup, invalidate the related query on a change, and let the wrapper own unsubscribe/resubscribe and effect cleanup. Background socket close events are expected; unexpected subscription failures remain reportable.

## Example
Excerpt from [hooks/use-realtime-channel.ts](../../../hooks/use-realtime-channel.ts):

```typescript
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        isBackgroundedRef.current = true;
        // Proactively disconnect so iOS doesn't force-close the WebSocket
        // with close code 1001, which would trigger a spurious CHANNEL_ERROR.
        unsubscribe();
      } else if (nextState === 'active') {
        isBackgroundedRef.current = false;
        // Tear down any existing channel before re-subscribing. A channel may
        // still be assigned (e.g. channelName changed while backgrounded) and
        // be stuck in a broken error state; unconditionally removing it and
        // re-subscribing guarantees a healthy connection without leaking the
        // old channel or creating a duplicate.
        unsubscribe();
        subscribe();
      }
    });

    return () => {
      appStateSub.remove();
      unsubscribe();
    };
```

## Files Using This Pattern
- [hooks/use-realtime-channel.ts](../../../hooks/use-realtime-channel.ts)
- [hooks/use-pay-dues-realtime.ts](../../../hooks/use-pay-dues-realtime.ts)
- [hooks/use-realtime-notifications.ts](../../../hooks/use-realtime-notifications.ts)

## Related
- [Decision: Native permissions, notifications, and lifecycle handling](../../decisions/007-native-integrations.md)
- [Feature: Camp shifts and planning](../../intent/feature-shifts-and-calendar.md)
- [Feature: Dues and payments](../../intent/feature-dues-and-payments.md)
- [Feature: Inbox and communication preferences](../../intent/feature-communications.md)

## Status
- **Created:** 2026-10-09 (Phase: Learn)
- **Status:** Active
- **Note:** Examples are verbatim excerpts of the existing source, not new implementations.
