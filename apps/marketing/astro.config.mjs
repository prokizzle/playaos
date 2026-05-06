import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  // React integration powers the block-canvas pilot on /pricing.
  // Astro renders <Canvas> + block components to static HTML at build
  // time; without a `client:` directive on the React island the page
  // stays purely static (no JS shipped to visitors).
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
  },
  site: "https://playaos.app",
});
