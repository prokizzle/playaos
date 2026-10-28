# GiveButter WebView Polish

**Date:** 2026-04-11
**Status:** Approved
**Scope:** 4 UX improvements to the payment WebView

## Context

The GiveButter WebView (`components/givebutter-webview.tsx`) loads a checkout page for camp dues payments. It works but feels disconnected — no loading indicator, no retry on error, no back-swipe protection, and no feedback while waiting for payment confirmation.

Payment completion is already handled by `usePayDuesRealtime` (Supabase Realtime subscription) which detects when the GiveButter webhook writes to the payments table. The `duesWizardMachine` auto-advances to the Confirmation step when `hasPaidBaseDues` becomes true. No WebView-based completion detection is needed.

## Features

### 1. Loading Indicator

**File:** `components/givebutter-webview.tsx`

Add a Paper `ProgressBar` (indeterminate mode) at the top of the WebView container.

- Show on mount, hide when `onLoadEnd` fires
- Use `startInLoadingState` WebView prop
- Track loading state with `isLoading` boolean
- The ProgressBar sits above the WebView (not overlaid) using `position: 'absolute'` at top

### 2. Retry Button on Error

**File:** `components/givebutter-webview.tsx`

Replace the current error state (only "Open in Browser") with:
- **"Try Again"** primary button — resets `hasError` to false and increments a `retryKey` state to force WebView remount
- **"Open in Browser"** secondary button — existing behavior, kept as fallback

### 3. Payment Waiting Indicator

**File:** `components/givebutter-webview.tsx`

After the WebView finishes loading (30 seconds after `onLoadEnd`), show a subtle text below the WebView: "Waiting for payment confirmation..." with an `ActivityIndicator`. This reassures users the app is listening for the GiveButter webhook to complete.

Use a `setTimeout` in the `onLoadEnd` handler. Clear the timeout on unmount.

### 4. Back-Swipe Prevention

**File:** `app/(member)/pay-dues.tsx`

Add a `beforeRemove` navigation listener when the user is on the Payment step (`activeIndex === 3`):

```typescript
useEffect(() => {
  if (activeIndex !== 3) return;

  const unsubscribe = navigation.addListener('beforeRemove', (e) => {
    e.preventDefault();
    // Show confirmation dialog
  });

  return unsubscribe;
}, [activeIndex, navigation]);
```

Show a Paper `Dialog` asking "Leave payment? Your progress may be lost." with "Stay" and "Leave" buttons. "Leave" calls `navigation.dispatch(e.data.action)`.

Import `useNavigation` from `expo-router` to access the navigation object.

## Files Changed

| File | Change |
|------|--------|
| `components/givebutter-webview.tsx` | ProgressBar loading, retry button, payment waiting indicator |
| `app/(member)/pay-dues.tsx` | `beforeRemove` listener with confirm dialog on Payment step |

No new files. No new dependencies.

## Testing

- Manual: open pay-dues → advance to Payment step → ProgressBar shows while WebView loads, hides after
- Manual: disconnect network → WebView error → "Try Again" button reloads, "Open in Browser" still works
- Manual: after WebView loads, wait 30s → "Waiting for payment confirmation..." appears
- Manual: on Payment step, swipe back → confirm dialog appears → "Stay" keeps you, "Leave" navigates back
- Manual: complete a test payment → Realtime detects it → wizard auto-advances to Confirmation
