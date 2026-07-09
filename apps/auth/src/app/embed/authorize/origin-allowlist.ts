// The embed-origin matcher now lives in @playa-os/shared/embed so the auth popup gate
// and the embed API CORS layer (services/api) share one implementation and cannot drift
// (PLA-934). Re-exported here to keep the existing local import path stable.
export { isAllowedEmbedOrigin } from "@playa-os/shared/embed";
