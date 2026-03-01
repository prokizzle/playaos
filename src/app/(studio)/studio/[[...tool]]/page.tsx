import type { Metadata, Viewport } from "next";
import { metadata as studioMetadata, viewport as studioViewport } from "next-sanity/studio";

import Studio from "./Studio";

export const metadata: Metadata = {
  ...studioMetadata,
  title: "Studio",
};

export const viewport: Viewport = {
  ...studioViewport,
  viewportFit: studioViewport.viewportFit as Viewport["viewportFit"],
};

export default function StudioPage() {
  return <Studio />;
}
