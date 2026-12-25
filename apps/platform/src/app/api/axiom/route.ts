// Browser-to-Axiom log proxy (ADR-137). Answers 204 and drops the batch when Axiom is not configured.
import { axiomProxyRoute } from "@playa-os/portal-infra/axiom/route";

export const POST = axiomProxyRoute;
