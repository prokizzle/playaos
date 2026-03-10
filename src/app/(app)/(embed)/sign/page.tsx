import { getLogoProps } from "@/lib/cms/site-settings";

import { SignEmbedClient } from "./sign-embed";

export default async function SignEmbedPage() {
  const logo = await getLogoProps();

  return <SignEmbedClient logoSrc={logo.src} />;
}
