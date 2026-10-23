import { DEMO_FLOWS } from "./flows";

const normalizeArg = (arg: string): string => arg.replace(/^"+|"+$/g, "");

export const parseFlowIds = (argv: string[]): string[] => {
  const normalized = argv.map(normalizeArg);
  const flowEqArg = normalized.find((arg) => arg.startsWith("--flow="));
  const flowIndex = normalized.indexOf("--flow");

  const rawFlowValue =
    flowEqArg?.replace("--flow=", "") || (flowIndex >= 0 && normalized[flowIndex + 1] ? normalized[flowIndex + 1] : "");

  if (!rawFlowValue) {
    return DEMO_FLOWS.map((flow) => flow.id);
  }

  const requestedIds = rawFlowValue
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  const validIds = new Set(DEMO_FLOWS.map((flow) => flow.id));
  const invalidIds = requestedIds.filter((id) => !validIds.has(id));
  if (invalidIds.length > 0) {
    throw new Error(`Unknown flow ID(s): ${invalidIds.join(", ")}. Available: ${Array.from(validIds).join(", ")}`);
  }

  return requestedIds;
};
