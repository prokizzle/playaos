"use client";

import { useEffect, useState } from "react";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { MailQuestion } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

const SUPPORT_EMAIL = "info@wafflecamp.com";

export function NotRegisteredContent() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        // No session — nothing to sign out; just show the generic copy.
        if (!user) {
          if (active) {
            setChecked(true);
          }
          return;
        }

        // The route is public and directly reachable, so mirror resolveAuthDestination here:
        // only a TRUE orphan (no profile / null role AND no application on file) is signed out.
        // Any account with a real role (applicant, member, admin, …) is a known funnel participant
        // — route it through /login (which resolves to /apply/status or the portal) WITHOUT ending
        // the session, and leave `checked` false so the spinner holds until navigation.
        // A query that ERRORS is never treated as "no row" — we render the page without signing
        // anyone out, so a transient DB/RLS failure can't misclassify a real user as an orphan.
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();
        if (profileError) {
          if (active) {
            setChecked(true);
          }
          return;
        }
        if (profile?.role) {
          router.replace("/login");
          return;
        }

        const { data: application, error: applicationError } = await supabase
          .from("applications")
          .select("id")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();
        if (applicationError) {
          if (active) {
            setChecked(true);
          }
          return;
        }
        if (application) {
          router.replace("/apply/status");
          return;
        }

        // Genuine orphan: capture the email for the mismatch hint, then end the session so the
        // user lands in a clean state and can retry with the account that's actually registered.
        if (active && user.email) {
          setEmail(user.email);
        }
        await supabase.auth.signOut();
        if (active) {
          setChecked(true);
        }
      } catch {
        // Best-effort — if the lookup or sign-out fails we still render the page.
        if (active) {
          setChecked(true);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [router]);

  if (!checked) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-base-200">
        <span className="loading loading-spinner loading-lg" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-base-200 p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <Image src="/icon-512.webp" alt="Waffles & House logo" width={56} height={56} className="rounded-xl" />
          </div>
          <div className="flex justify-center">
            <div className="rounded-full bg-warning/10 p-6 text-warning">
              <MailQuestion className="h-12 w-12" />
            </div>
          </div>
          <h1 className="font-bold text-3xl tracking-tight">Account not registered</h1>
          <p className="text-base-content/60">
            {email ? (
              <>
                <span className="font-medium text-base-content/80">{email}</span> isn&apos;t linked to a Waffles &amp;
                House membership.
              </>
            ) : (
              <>That account isn&apos;t linked to a Waffles &amp; House membership.</>
            )}
          </p>
        </div>

        <div className="space-y-2 text-base-content/70 text-sm">
          <p>If you applied with a different email address, sign in with that one instead.</p>
          <p>New here? You&apos;re welcome to apply — we&apos;d love to meet you.</p>
        </div>

        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/apply" className="btn btn-primary">
            Apply to join
          </Link>
          <Link href="/login" className="btn btn-outline">
            Use a different account
          </Link>
        </div>

        <p className="text-base-content/50 text-sm">
          Think this is a mistake?{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`} className="link">
            Contact {SUPPORT_EMAIL}
          </a>
        </p>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;No spectators &mdash; participants only.&rdquo;
        </div>
      </div>
    </div>
  );
}
