import { getLogoProps } from "@/lib/cms/site-settings";

import { SignEmbedClient } from "./sign-embed";

export default function SignEmbedPage() {
  const logo = getLogoProps();

  return <SignEmbedClient logoSrc={logo.src} />;
}
