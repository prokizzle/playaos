import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "Waffles & House",
  version: packageJson.version,
  copyright: `© ${currentYear}, Waffles & House.`,
  meta: {
    title: "Waffles & House | Burning Man Camp",
    description:
      "Apply to join Waffles & House, a participatory Burning Man camp offering waffles, house music, and community. Manage your membership, shifts, and camp logistics.",
  },
  url: "https://app.wafflecamp.com",
};
