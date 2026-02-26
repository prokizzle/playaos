import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "Example Camp",
  version: packageJson.version,
  copyright: `© ${currentYear}, Example Camp.`,
  meta: {
    title: "Example Camp | Burning Man Camp",
    description:
      "Apply to join Example Camp, a participatory Burning Man camp offering waffles, house music, and community. Manage your membership, shifts, and camp logistics.",
  },
  url: "https://app.wafflecamp.com",
};
