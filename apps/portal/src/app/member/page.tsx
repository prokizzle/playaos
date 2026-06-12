import { redirect } from "next/navigation";

/**
 * Member root — redirects to the member dashboard.
 */
export default function MemberHome() {
  redirect("/member/dashboard");
}
