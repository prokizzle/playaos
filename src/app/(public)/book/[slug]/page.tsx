import { notFound } from "next/navigation";

import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { getDefaultOrgId } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { applications, bookingLinks, profiles } from "@/lib/drizzle/schema/schema";

import { BookingCalendar } from "./booking-calendar";

interface BookingPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ applicationId?: string }>;
}

export async function generateMetadata({ params }: BookingPageProps): Promise<Metadata> {
  const { slug } = await params;
  const orgId = await getDefaultOrgId();

  const bookingLink = await db.query.bookingLinks.findFirst({
    where: and(eq(bookingLinks.slug, slug), eq(bookingLinks.isActive, true), eq(bookingLinks.orgId, orgId)),
    columns: { title: true, description: true },
  });

  if (!bookingLink) {
    return { title: "Booking Not Found" };
  }

  const title = `${bookingLink.title} | Camp`;
  const description = bookingLink.description ?? undefined;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}

export default async function BookingPage({ params, searchParams }: BookingPageProps) {
  const { slug } = await params;
  const { applicationId } = await searchParams;
  const orgId = await getDefaultOrgId();

  // Get booking link
  const bookingLink = await db.query.bookingLinks.findFirst({
    where: and(eq(bookingLinks.slug, slug), eq(bookingLinks.isActive, true), eq(bookingLinks.orgId, orgId)),
  });

  if (!bookingLink) {
    notFound();
  }

  // If applicationId provided, verify it exists and get applicant info
  let applicant: { id: string; name: string; email: string } | null = null;

  if (applicationId) {
    const [application] = await db
      .select({
        id: applications.id,
        status: applications.status,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(applications)
      .leftJoin(profiles, eq(applications.userId, profiles.id))
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)))
      .limit(1);

    if (application?.status === "invite_sent" && application.profileEmail) {
      applicant = {
        id: application.id,
        name: application.profileName || "",
        email: application.profileEmail || "",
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
          <p className="mt-2 text-base-content/60 text-sm">{bookingLink.durationMinutes} minutes</p>
        </div>

        <BookingCalendar slug={slug} duration={bookingLink.durationMinutes} applicant={applicant} />
      </div>
    </div>
  );
}
