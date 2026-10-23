import { legacyFunctionPausedResponse } from "../_shared/legacy-function-paused.ts";

// OneSignal was removed. Clearing migration flags must not restore its sender.
Deno.serve(legacyFunctionPausedResponse);
