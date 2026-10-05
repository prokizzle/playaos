import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: "PlayaOS Developer Docs",
      url: "/docs",
    },
    links: [
      { text: "Get an API key", url: "https://app.playaos.app" },
      { text: "Changelog", url: "/docs/changelog" },
    ],
  };
}
