import { getCampBranding } from "@playa-os/portal-data/config/camp";

import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

/** App config. Camp name and URL come from env via getCampBranding(). */
export function getAppConfig() {
  const camp = getCampBranding();
  return {
    name: camp.name,
    version: packageJson.version,
    copyright: `© ${currentYear}, ${camp.name}.`,
    meta: {
      title: `${camp.name} | Burning Man Theme Camp`,
      description: `Apply to join ${camp.name}. Manage your membership, shifts, and camp logistics.`,
    },
    url: camp.appUrl,
  };
}

/** For backwards compatibility where a static object is expected. Prefer getAppConfig() so env is read at call time. */
export const APP_CONFIG = {
  get name() {
    return getCampBranding().name;
  },
  get version() {
    return packageJson.version;
  },
  get copyright() {
    return `© ${currentYear}, ${getCampBranding().name}.`;
  },
  get meta() {
    const camp = getCampBranding();
    return {
      title: `${camp.name} | Burning Man Theme Camp`,
      description: `Apply to join ${camp.name}. Manage your membership, shifts, and camp logistics.`,
    };
  },
  get url() {
    return getCampBranding().appUrl;
  },
};
