import type { RvShelterData } from "./contracts";

type ShelterPath = "tent" | "rv" | "join";

export const buildRvShelterPayload = (input: {
  name: string;
  rvLengthFt: number;
  rvAmperage: 30 | 50;
  maxOccupants: number;
  rvPayerIsSelf: boolean | null;
  rvDuesPayerId: string | null;
  mateIds: string[];
  hasSpaceForOthers: boolean;
  askingPrice: number | null;
}): RvShelterData => ({
  name: input.name,
  rv_length_ft: input.rvLengthFt,
  rv_amperage: input.rvAmperage,
  max_occupants: input.maxOccupants,
  rv_dues_payer_user_id: input.rvPayerIsSelf ? null : input.rvDuesPayerId,
  mate_user_ids: input.mateIds,
  hasSpaceForOthers: input.hasSpaceForOthers,
  askingPrice: input.hasSpaceForOthers ? input.askingPrice : null,
});

export const computeAvailableMateSearchResults = <T extends { id: string }>(
  results: T[],
  mates: Array<{ id: string }>,
): T[] => {
  const selectedMateIds = new Set(mates.map((mate) => mate.id));
  return results.filter((result) => !selectedMateIds.has(result.id));
};

export const deriveShelterWizardView = (input: { path: ShelterPath | null }): "root" | "tent" | "rv-payer" | "join" => {
  if (input.path === "tent") return "tent";
  if (input.path === "rv") return "rv-payer";
  if (input.path === "join") return "join";
  return "root";
};

export const formatOccupantCount = (currentOccupants: number): string =>
  `${currentOccupants} occupant${currentOccupants === 1 ? "" : "s"}`;

export const buildPendingRequestSummary = (pendingNames: string[]): string => {
  const count = pendingNames.length;
  if (count === 0) return "";
  const memberLabel = `${count} member${count === 1 ? "" : "s"}`;
  const verb = count === 1 ? "wants" : "want";
  return `${memberLabel} ${verb} to join your RV: ${pendingNames.join(", ")}`;
};

export const deriveRvPayerDescription = (rvPayerIsSelf: boolean | null, rvDuesPayerName: string | null): string => {
  if (rvPayerIsSelf) return "You're paying the RV fees.";
  return `${rvDuesPayerName ?? "Someone else"} is paying the RV fees.`;
};
