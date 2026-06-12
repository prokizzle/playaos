import { redirect } from "next/navigation";

/**
 * Portal home — redirects authenticated users to their dashboard.
 * Members go to /member, admins could go to /admin.
 */
export default function PortalHome() {
  // TODO: Check auth state and role, redirect accordingly
  redirect("/member/dashboard");
}
