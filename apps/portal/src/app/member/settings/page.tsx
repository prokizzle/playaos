import { redirectWithinMember } from "@/lib/member-redirect";

/** The settings index is the Account pane; the layout renders the pane switcher. */
export default async function MemberSettingsPage() {
  await redirectWithinMember("/member/settings/account");
}
