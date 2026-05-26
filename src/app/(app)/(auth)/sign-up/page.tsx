import { redirect } from "next/navigation";

import { getSignedInAuthRedirect } from "@/lib/auth/fast-path";
import { authAppUrl } from "@/lib/auth/flags";
import { getPlatformUser } from "@/lib/auth/platform";
import { getRequestOrg } from "@/lib/org-context.server";

export default async function SignUpPage() {
  // Signed-in fast path — avoids wasting a roundtrip through auth.playaos.app.
  const [user, org] = await Promise.all([getPlatformUser(), getRequestOrg()]);
  const signedInRedirect = await getSignedInAuthRedirect(user, org);
  if (signedInRedirect) redirect(signedInRedirect);

  const returnTo = "/";
  const target = org ? `${authAppUrl}/c/${org.slug}/sign-up` : `${authAppUrl}/sign-up`;
  redirect(`${target}?return_to=${encodeURIComponent(returnTo)}`);
}
