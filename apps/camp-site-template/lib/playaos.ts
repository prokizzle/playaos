// The only module that holds the org API key. `server-only` makes importing it from a client
// component a build error, so the key cannot reach the browser bundle.
import "server-only";

import { createClient, type PlayaOSClient } from "@playaos/api-client";

import { type ConfigResult, type Env, readApiConfig } from "./config";

/** A PlayaOS client for this camp's org key, or the variables still to set. */
export function playaosClient(env: Env = process.env): ConfigResult<PlayaOSClient> {
  const api = readApiConfig(env);
  if (!api.ok) return api;
  return { ok: true, config: createClient({ baseUrl: api.config.apiUrl, apiKey: api.config.apiKey }) };
}
