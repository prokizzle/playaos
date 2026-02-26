import { redirect } from "next/navigation";

/**
 * Theme is fixed to Lemonade site-wide. Redirect to settings.
 */
export default function ThemeSettingsPage() {
  redirect("/member/settings");
}
