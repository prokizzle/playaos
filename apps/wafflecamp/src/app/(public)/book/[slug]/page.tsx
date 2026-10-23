import { notFound } from "next/navigation";

import type { Metadata } from "next";

import { resolveBackend } from "@/lib/playaos/flag";
import { createServiceClient } from "@/lib/supabase/server";

import { BookingCalendar } from "./booking-calendar";

interface BookingPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ applicationId?: string }>;
}

export async function generateMetadata({ params }: BookingPageProps): Promise<Metadata> {
  if (resolveBackend("applications") === "playaos") return { title: "Interview invitation" };
  const { slug } = await params;
  const supabase = createServiceClient();

  const { data: bookingLink } = await supabase
    .from("booking_links")
    .select("title, description")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (!bookingLink) {
    return { title: "Booking Not Found" };
  }

  return {
    title: `${bookingLink.title} | Waffles & House`,
    description: bookingLink.description ?? undefined,
  };
}

export default async function BookingPage({ params, searchParams }: BookingPageProps) {
  if (resolveBackend("applications") === "playaos")
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="font-semibold text-2xl">Request a new interview invitation</h1>
        <p>This booking link has been replaced. Please contact your camp interviewer for a new invitation.</p>
      </main>
    );
  const { slug } = await params;
  const { applicationId } = await searchParams;
  const supabase = createServiceClient();

  // Get booking link
  const { data: bookingLink, error } = await supabase
    .from("booking_links")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (error || !bookingLink) {
    notFound();
  }

  // If applicationId provided, verify it exists and get applicant info
  let applicant: { id: string; name: string; email: string } | null = null;

  if (applicationId) {
    const { data: application } = await supabase
      .from("applications")
      .select(`
        id,
        status,
        profile:profiles!user_id(name, email)
      `)
      .eq("id", applicationId)
      .single();

    if (application?.status === "invite_sent" && application.profile) {
      applicant = {
        id: application.id,
        name: application.profile.name || "",
        email: application.profile.email || "",
      };
    }
  }

  return (
    <div className="min-h-screen bg-base-200">
      <div className="container mx-auto max-w-4xl px-4 py-8">
        <div className="mb-8 text-center">
          <h1 className="mb-2 font-bold text-3xl text-base-content">{bookingLink.title}</h1>
          {bookingLink.description && (
            <p className="mx-auto max-w-xl text-base-content/70">{bookingLink.description}</p>
          )}
          <p className="mt-2 text-base-content/60 text-sm">{bookingLink.duration_minutes} minutes</p>
        </div>

        <BookingCalendar slug={slug} duration={bookingLink.duration_minutes} applicant={applicant} />
      </div>
    </div>
  );
}
