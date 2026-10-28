# GiveButter WebView Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve the payment WebView UX with loading indicator, error retry, payment waiting feedback, and back-swipe prevention.

**Architecture:** All changes are to 2 existing files. The WebView gains loading/retry/waiting states via new state variables. The pay-dues wizard gains a `beforeRemove` listener with a confirm dialog on the Payment step.

**Tech Stack:** React Native Paper (ProgressBar, Dialog, ActivityIndicator), react-native-webview, Expo Router

**Spec:** `docs/superpowers/specs/2026-04-11-givebutter-webview-polish-design.md`

---

## Task 1: Loading Indicator + Retry Button + Waiting Indicator

**Files:**
- Modify: `components/givebutter-webview.tsx`

- [ ] **Step 1: Add new state variables and imports**

In `components/givebutter-webview.tsx`, update the imports. Add `ActivityIndicator` and `ProgressBar` to the react-native-paper import:

```typescript
import { ActivityIndicator, Button, ProgressBar, Text, useTheme } from 'react-native-paper';
```

Add new state variables inside the `GivebutterWebView` component, after the existing `hasError` state:

```typescript
const [isLoading, setIsLoading] = useState(true);
const [retryKey, setRetryKey] = useState(0);
const [showWaiting, setShowWaiting] = useState(false);
const waitingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
```

Add `useRef` to the React import:

```typescript
import { useCallback, useRef, useState } from 'react';
```

- [ ] **Step 2: Add load handlers**

Add `onLoadEnd` handler after the existing `handleHttpError`:

```typescript
const handleLoadEnd = useCallback(() => {
  setIsLoading(false);
  // Show "waiting for confirmation" after 30 seconds
  waitingTimerRef.current = setTimeout(() => {
    setShowWaiting(true);
  }, 30000);
}, []);
```

Add a cleanup effect:

```typescript
useEffect(() => {
  return () => {
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
  };
}, []);
```

Add `useEffect` to the React import (already has `useCallback` and `useState`):

```typescript
import { useCallback, useEffect, useRef, useState } from 'react';
```

- [ ] **Step 3: Add retry handler**

Add a retry handler after `handleLoadEnd`:

```typescript
const handleRetry = useCallback(() => {
  setHasError(false);
  setIsLoading(true);
  setShowWaiting(false);
  if (waitingTimerRef.current) {
    clearTimeout(waitingTimerRef.current);
  }
  setRetryKey((k) => k + 1);
}, []);
```

- [ ] **Step 4: Update the error UI**

Replace the existing error state return block:

```typescript
if (hasError || Platform.OS === 'web') {
  return (
    <View style={styles.errorContainer}>
      <Text style={[styles.errorText, { color: theme.colors.onSurfaceVariant }]}>
        Unable to load the payment form here.
      </Text>
      <Button mode="contained" onPress={openInBrowser}>
        Open in Browser
      </Button>
    </View>
  );
}
```

With:

```typescript
if (hasError || Platform.OS === 'web') {
  return (
    <View style={styles.errorContainer}>
      <Text style={[styles.errorText, { color: theme.colors.onSurfaceVariant }]}>
        Unable to load the payment form.
      </Text>
      {Platform.OS !== 'web' && (
        <Button mode="contained" onPress={handleRetry}>
          Try Again
        </Button>
      )}
      <Button mode="outlined" onPress={openInBrowser}>
        Open in Browser
      </Button>
    </View>
  );
}
```

- [ ] **Step 5: Update the WebView render**

Replace the existing WebView return block:

```typescript
return (
  <View style={styles.container}>
    <WebView
      key={safeId}
      source={{ uri: checkoutUrl }}
      style={styles.webview}
      onError={handleError}
      onHttpError={handleHttpError}
      javaScriptEnabled
      domStorageEnabled
      originWhitelist={CHECKOUT_ORIGIN_WHITELIST}
    />
    <View style={styles.browserLinkWrap}>
      <Button mode="outlined" compact onPress={openInBrowser}>
        Open in Browser
      </Button>
    </View>
  </View>
);
```

With:

```typescript
return (
  <View style={styles.container}>
    {isLoading && (
      <ProgressBar indeterminate style={styles.progressBar} />
    )}
    <WebView
      key={`${safeId}-${retryKey}`}
      source={{ uri: checkoutUrl }}
      style={styles.webview}
      onError={handleError}
      onHttpError={handleHttpError}
      onLoadEnd={handleLoadEnd}
      javaScriptEnabled
      domStorageEnabled
      originWhitelist={CHECKOUT_ORIGIN_WHITELIST}
    />
    {showWaiting && (
      <View style={styles.waitingContainer}>
        <ActivityIndicator size="small" />
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.onSurfaceVariant, marginLeft: 8 }}
        >
          Waiting for payment confirmation...
        </Text>
      </View>
    )}
    <View style={styles.browserLinkWrap}>
      <Button mode="outlined" compact onPress={openInBrowser}>
        Open in Browser
      </Button>
    </View>
  </View>
);
```

- [ ] **Step 6: Add new styles**

Add to the `StyleSheet.create()`:

```typescript
progressBar: {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  zIndex: 1,
},
waitingContainer: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  paddingVertical: 8,
},
```

- [ ] **Step 7: Commit**

```bash
git add components/givebutter-webview.tsx
git commit -m "feat: add loading indicator, retry button, and waiting state to payment WebView"
```

---

## Task 2: Back-Swipe Prevention on Payment Step

**Files:**
- Modify: `app/(member)/pay-dues.tsx`

- [ ] **Step 1: Add imports**

In `app/(member)/pay-dues.tsx`, add `useNavigation` and `Dialog`, `Portal` imports:

```typescript
import { useNavigation } from 'expo-router';
```

Add `Dialog` and `Portal` to the existing react-native-paper import:

```typescript
import { ActivityIndicator, Button, Dialog, Portal, Text, useTheme } from 'react-native-paper';
```

- [ ] **Step 2: Add state and navigation ref**

Inside `PayDuesScreen`, after the existing state declarations, add:

```typescript
const navigation = useNavigation();
const [showLeaveDialog, setShowLeaveDialog] = useState(false);
const pendingAction = useRef<any>(null);
```

Add `useRef` to the React import:

```typescript
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
```

- [ ] **Step 3: Add beforeRemove listener**

Add this effect after the existing `useEffect` blocks (around line 68):

```typescript
useEffect(() => {
  if (activeIndex !== 3) return;

  const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
    e.preventDefault();
    pendingAction.current = e.data.action;
    setShowLeaveDialog(true);
  });

  return unsubscribe;
}, [activeIndex, navigation]);
```

- [ ] **Step 4: Add dialog handlers**

Add handler functions:

```typescript
const handleStay = useCallback(() => {
  setShowLeaveDialog(false);
  pendingAction.current = null;
}, []);

const handleLeave = useCallback(() => {
  setShowLeaveDialog(false);
  if (pendingAction.current) {
    navigation.dispatch(pendingAction.current);
    pendingAction.current = null;
  }
}, [navigation]);
```

- [ ] **Step 5: Add the Dialog component**

Inside the `SafeAreaView` return, just before the closing `</SafeAreaView>` tag, add:

```tsx
<Portal>
  <Dialog visible={showLeaveDialog} onDismiss={handleStay}>
    <Dialog.Title>Leave payment?</Dialog.Title>
    <Dialog.Content>
      <Text variant="bodyMedium">
        Your payment progress may be lost. Are you sure you want to leave?
      </Text>
    </Dialog.Content>
    <Dialog.Actions>
      <Button onPress={handleStay}>Stay</Button>
      <Button onPress={handleLeave}>Leave</Button>
    </Dialog.Actions>
  </Dialog>
</Portal>
```

- [ ] **Step 6: Commit**

```bash
git add 'app/(member)/pay-dues.tsx'
git commit -m "feat: add back-swipe prevention dialog on payment step"
```

---

## Task 3: Final Verification & Lint

- [ ] **Step 1: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 2: Run all tests**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 3: Run lint**

Run: `npm run lint`
Expected: No errors. If formatting issues, run `npm run lint:fix`.

- [ ] **Step 4: Manual verification**

1. Open pay-dues → advance to Payment step → ProgressBar shows while WebView loads, hides after
2. Disconnect network or load invalid URL → error state shows "Try Again" + "Open in Browser"
3. Tap "Try Again" → WebView reloads
4. After WebView loads, wait 30s → "Waiting for payment confirmation..." appears
5. On Payment step, swipe back or tap back → confirm dialog appears
6. Tap "Stay" → dialog closes, stays on payment
7. Tap "Leave" → navigates back to previous step
8. Test on both iOS and Android

- [ ] **Step 5: Commit any fixes**

```bash
git add -A
git commit -m "chore: lint and format fixes for WebView polish"
```
