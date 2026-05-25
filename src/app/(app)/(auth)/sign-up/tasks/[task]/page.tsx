import { redirect } from "next/navigation";

// Legacy auth providers may post sign-up tasks (e.g. "choose-organization") here.
// We handle org creation ourselves at /orgs/new.
export default function SignUpTaskPage() {
  redirect("/orgs/new");
}
