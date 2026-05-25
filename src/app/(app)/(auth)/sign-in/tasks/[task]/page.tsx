import { redirect } from "next/navigation";

// Legacy auth providers may post sign-in tasks (e.g. "choose-organization") here after sign-in flow completion.
// We handle org selection ourselves at /orgs (picker + "Register a camp" CTA).
export default function SignInTaskPage() {
  redirect("/orgs");
}
