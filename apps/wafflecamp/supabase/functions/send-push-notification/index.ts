import { legacyFunctionPausedResponse } from "../_shared/legacy-function-paused.ts";

// The APNs sender was retired. Keep its deployed URL paused for unexpected callers.
Deno.serve(legacyFunctionPausedResponse);
