import { redirect } from "next/navigation";

import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";

interface PageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ result?: string }>;
}

async function handleShelterAction(formData: FormData) {
  "use server";

  const token = formData.get("token");
  const action = formData.get("action");

  if (typeof token !== "string" || !token.trim()) {
    redirect("/confirm/shelter/?result=invalid");
  }

  if (typeof action !== "string" || !["confirm", "decline"].includes(action)) {
    redirect(`/confirm/shelter/${token}?result=invalid`);
  }

  const verified = verifyShelterInviteToken(token);

  if (!verified.ok) {
    redirect(`/confirm/shelter/${token}?result=invalid-token`);
  }

  const { shelterId, requesterId, orgId } = verified;

  let redirectUrl = "";
  try {
    if (action === "confirm") {
      // Atomic UPDATE: only succeeds if the row still has status = 'pending'.
      // If a concurrent request already confirmed it, 0 rows are updated and
      // we redirect to the already-confirmed result instead of double-mutating.
      const updated = await db
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(
          and(
            eq(shelterAssignments.shelterId, shelterId),
            eq(shelterAssignments.userId, requesterId),
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.status, "pending"),
          ),
        )
        .returning({ id: shelterAssignments.id });

      if (updated.length === 0) {
        // Row was already handled (confirmed or deleted) by a prior/concurrent request.
        redirect(`/confirm/shelter/${token}?result=already-confirmed`);
      }

      await upsertCampYear(requesterId, new Date().getFullYear(), orgId, { shelterWizardDone: true });
      redirectUrl = `/confirm/shelter/${token}?result=confirmed`;
    } else if (action === "decline") {
      // Atomic DELETE scoped to shelterId + userId + orgId.
      // If 0 rows deleted the invite was already handled; redirect accordingly.
      const deleted = await db
        .delete(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.shelterId, shelterId),
            eq(shelterAssignments.userId, requesterId),
            eq(shelterAssignments.orgId, orgId),
          ),
        )
        .returning({ id: shelterAssignments.id });

      if (deleted.length === 0) {
        redirect(`/confirm/shelter/${token}?result=already-confirmed`);
      }

      redirectUrl = `/confirm/shelter/${token}?result=declined`;
    }
  } catch (err) {
    logError(err, { action: "confirm-shelter", extra: { shelterId, requesterId, orgId } });
    redirectUrl = `/confirm/shelter/${token}?result=error`;
  }

  redirect(redirectUrl);
}

export default async function ConfirmShelterPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const { result } = await searchParams;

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

  // Load shelter, requester, and current assignment status in one pass.
  // The assignment status is the authoritative source of truth — ?result= is
  // only a hint used to carry the outcome across the redirect.
  const [shelter, requester, assignment] = await Promise.all([
    db.query.shelters.findFirst({
      where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)),
      columns: { id: true, name: true, orgId: true },
    }),
    db.query.profiles.findFirst({
      where: and(eq(profiles.id, requesterId), eq(profiles.orgId, orgId)),
      columns: { id: true, name: true },
    }),
    db.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.shelterId, shelterId),
        eq(shelterAssignments.userId, requesterId),
        eq(shelterAssignments.orgId, orgId),
      ),
      columns: { id: true, status: true },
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

  // Use DB state as the source of truth for already-handled invites.
  // The ?result= param is a hint for the post-action redirect, but the DB
  // state takes precedence so stale tabs or back-navigation show the correct UI.
  if (!assignment) {
    // Assignment was deleted (declined) or never existed.
    if (result === "declined") {
      return (
        <ConfirmResult
          icon="✗"
          heading="Request declined"
          body={`${requester.name}'s request to join ${shelter.name ?? "your shelter"} has been declined.`}
        />
      );
    }
    return <ConfirmResult icon="🔍" heading="Request not found" body="This join request no longer exists." />;
  }

  if (assignment.status === "confirmed") {
    return (
      <ConfirmResult
        icon="✅"
        heading={result === "confirmed" ? "Request confirmed!" : "Already confirmed"}
        body={`${requester.name} has been added to ${shelter.name ?? "your shelter"}.`}
      />
    );
  }

  // Surface any error result that came back from the server action.
  if (result === "error") {
    return (
      <ConfirmResult icon="⚠️" heading="Something went wrong" body="Could not process the request. Please try again." />
    );
  }

  if (result === "invalid") {
    return (
      <ConfirmResult
        icon="⚠️"
        heading="Invalid Request"
        body="This request is invalid. Please check the link and try again."
      />
    );
  }

  // Assignment exists and is still pending — render confirm/decline form (no mutations on GET).
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="text-4xl">🏠</div>
        <h1 className="font-bold text-xl">Shelter join request</h1>
        <p className="text-base-content/60">
          <strong>{requester.name}</strong> wants to join <strong>{shelter.name ?? "your shelter"}</strong>.
        </p>
        <form action={handleShelterAction} className="flex justify-center gap-3">
          <input type="hidden" name="token" value={token} />
          <Button type="submit" variant="success" name="action" value="confirm">
            Confirm
          </Button>
          <Button type="submit" variant="outline" className="btn-error" name="action" value="decline">
            Decline
          </Button>
        </form>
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
