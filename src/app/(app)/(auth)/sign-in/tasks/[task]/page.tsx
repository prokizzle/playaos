import { redirect } from "next/navigation";

// Clerk posts sign-in tasks (e.g. "choose-organization") to this route after finalize().
// We handle org selection ourselves at /orgs (picker + "Register a camp" CTA).
export default function SignInTaskPage() {
  redirect("/orgs");
}
