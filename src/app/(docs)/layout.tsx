import type { ReactNode } from "react";

import { RootProvider } from "fumadocs-ui/provider/next";

export default function Layout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <RootProvider theme={{ enabled: false }}>
      <div className="flex flex-col min-h-screen">{children}</div>
    </RootProvider>
  );
}
