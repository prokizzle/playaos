import { redirect } from "next/navigation";

// Clerk posts sign-up tasks (e.g. "choose-organization") to this route.
// We handle org creation ourselves at /orgs/new.
export default function SignUpTaskPage() {
  redirect("/orgs/new");
}
