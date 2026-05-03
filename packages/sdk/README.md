# @playaos/sdk

React SDK for embedding PlayaOS into your camp's own site. Today it provides a Provider/context layer over `@playaos/api-client`; hooks and drop-in components ship in subsequent releases.

## Install

```bash
npm install @playaos/sdk
```

## Quick start

```tsx
import { PlayaOSProvider } from "@playaos/sdk";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <PlayaOSProvider
      apiKey={process.env.NEXT_PUBLIC_PLAYAOS_API_KEY!}
      organization="my-camp"
    >
      {children}
    </PlayaOSProvider>
  );
}
```

Hooks and drop-in components ship in subsequent SDK releases.
