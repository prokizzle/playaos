import { notFound } from "next/navigation";

import { preview } from "@/lib/playaos/signed-shelter-confirmation";

import { confirmShelterRequest, declineShelterRequest } from "./actions";
import { ConfirmButtons } from "./confirm-buttons";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function ShelterConfirmPage({ params }: PageProps) {
  const { token } = await params;

  const details = await preview(token).catch(() => null);
  if (!details) notFound();
  const { requesterName, shelterName } = details;

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="card bg-base-100 shadow-md">
          <div className="card-body space-y-4">
            <h1 className="card-title text-xl">Shelter Request</h1>

            <p className="text-base-content/70">
              <strong>{requesterName}</strong> wants to join <strong>{shelterName}</strong>.
            </p>

            <ConfirmButtons token={token} actions={{ confirmShelterRequest, declineShelterRequest }} />
          </div>
        </div>
      </div>
    </div>
  );
}
