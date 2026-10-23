import { legacyFunctionPausedResponse } from "../_shared/legacy-function-paused.ts";

// Do not restore the one-off transfer's credential, personal mappings or mutation loop.
Deno.serve(legacyFunctionPausedResponse);
