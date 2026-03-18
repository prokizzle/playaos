import daisyui from "daisyui";
import type { Config } from "tailwindcss";

const config = {
  content: ["./src/**/*.{ts,tsx}"],
  plugins: [daisyui],
  daisyui: {
    themes: ["light", "dark", "cupcake", "lemonade", "nord", "forest", "dracula", "sunset", "corporate", "autumn"],
  },
} satisfies Config & { daisyui: Record<string, unknown> };

export default config;
