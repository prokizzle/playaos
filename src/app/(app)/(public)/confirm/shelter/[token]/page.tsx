import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";

interface PageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ action?: string }>;
}

export default async function ConfirmShelterPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const { action } = await searchParams;

  const verified = verifyShelterInviteToken(token);

  if (!verified.ok) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8">
        <div className="w-full max-w-md text-center">
          <div className="text-4xl">⚠️</div>
          <h1 className="mt-4 font-bold text-xl">
            {verified.reason === "expired" ? "Link has expired" : "Invalid link"}
          </h1>
          <p className="mt-2 text-base-content/60">
            {verified.reason === "expired"
              ? "This confirmation link expired after 7 days. The member will need to submit a new join request."
              : "This link is not valid. It may have been tampered with."}
          </p>
        </div>
      </main>
    );
  }

  const { shelterId, requesterId, orgId } = verified;

  // Load shelter and requester info for display — scope both queries to orgId from token
  const [shelter, requester] = await Promise.all([
    db.query.shelters.findFirst({
      where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
      columns: { id: true, name: true, orgId: true },
    }),
    db.query.profiles.findFirst({
      where: and(eq(profiles.id, requesterId), eq(profiles.orgId, orgId)),
      columns: { id: true, name: true },
    }),
  ]);

  if (!shelter || !requester) {
    return (
      <main className="flex min-h-screen items-center justify-center p-8">
        <div className="w-full max-w-md text-center">
          <div className="text-4xl">🔍</div>
          <h1 className="mt-4 font-bold text-xl">Not found</h1>
          <p className="mt-2 text-base-content/60">The shelter or member no longer exists.</p>
        </div>
      </main>
    );
  }

  // Handle the action if provided
  if (action === "confirm" || action === "decline") {
    const existing = await db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.userId, requesterId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, status: true },
    });

    if (!existing) {
      return <ConfirmResult icon="🔍" heading="Request not found" body="This join request no longer exists." />;
    }

    if (existing.status === "confirmed") {
      return (
        <ConfirmResult
          icon="✅"
          heading="Already confirmed"
          body={`${requester.name} is already a member of this shelter.`}
        />
      );
    }

    try {
      if (action === "confirm") {
        await db.update(shelterAssignments).set({ status: "confirmed" }).where(eq(shelterAssignments.id, existing.id));

        // Make sure wizard is marked done for requester
        await upsertCampYear(requesterId, new Date().getFullYear(), orgId, { shelterWizardDone: true });

        return (
          <ConfirmResult
            icon="✅"
            heading="Request confirmed!"
            body={`${requester.name} has been added to ${shelter.name ?? "your shelter"}.`}
          />
        );
      }

      if (action === "decline") {
        await db.delete(shelterAssignments).where(eq(shelterAssignments.id, existing.id));

        return (
          <ConfirmResult
            icon="✗"
            heading="Request declined"
            body={`${requester.name}'s request to join ${shelter.name ?? "your shelter"} has been declined.`}
          />
        );
      }
    } catch (err) {
      logError(err, { action: "confirm-shelter", extra: { shelterId, requesterId, orgId } });
      return (
        <ConfirmResult
          icon="⚠️"
          heading="Something went wrong"
          body="Could not process the request. Please try again."
        />
      );
    }
  }

  // No action yet — show the shelter name + requester for context (shouldn't normally be reached
  // since links include ?action=confirm or ?action=decline, but handle gracefully)
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="w-full max-w-md space-y-4 text-center">
        <div className="text-4xl">🏠</div>
        <h1 className="font-bold text-xl">Shelter join request</h1>
        <p className="text-base-content/60">
          <strong>{requester.name}</strong> wants to join <strong>{shelter.name ?? "your shelter"}</strong>.
        </p>
        <p className="text-base-content/40 text-sm">Use the confirm or decline link from the email.</p>
      </div>
    </main>
  );
}

function ConfirmResult({ icon, heading, body }: { icon: string; heading: string; body: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="w-full max-w-md space-y-3 text-center">
        <div className="text-5xl">{icon}</div>
        <h1 className="font-bold text-xl">{heading}</h1>
        <p className="text-base-content/60">{body}</p>
      </div>
    </main>
  );
}
