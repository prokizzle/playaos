import { axiomOnRequestError } from "@playa-os/portal-infra/axiom/instrumentation";

/**
 * Report uncaught request errors to Axiom (ADR-137). Inert without AXIOM_TOKEN and AXIOM_DATASET, never
 * throws, and logs no headers or query strings.
 */
export const onRequestError = axiomOnRequestError;
