import { redirect } from "next/navigation";

/** The settings index is the Account pane; the layout renders the pane switcher. */
export default function MemberSettingsPage() {
  redirect("/member/settings/account");
}
