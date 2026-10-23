import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { verifyToken } from "./auth";
import { registerAddPackingItem } from "./tools/add-packing-item";
import { registerAssignItemToBin } from "./tools/assign-item-to-bin";
import { registerBulkAssignItemsToBins } from "./tools/bulk-assign-items-to-bins";
import { registerCreateBin } from "./tools/create-bin";
import { registerDeleteBin } from "./tools/delete-bin";
import { registerGetMyPackingList } from "./tools/get-my-packing-list";
import { registerListMyBins } from "./tools/list-my-bins";
import { registerMergeBins } from "./tools/merge-bins";
import { registerRenameBin } from "./tools/rename-bin";
import { registerSearchPackingList } from "./tools/search-packing-list";
import { registerUpdateItemStatus } from "./tools/update-item-status";
import { registerWhatAmIMissing } from "./tools/what-am-i-missing";

const baseHandler = createMcpHandler(
  (server) => {
    registerSearchPackingList(server);
    registerGetMyPackingList(server);
    registerAddPackingItem(server);
    registerUpdateItemStatus(server);
    registerListMyBins(server);
    registerCreateBin(server);
    registerAssignItemToBin(server);
    registerBulkAssignItemsToBins(server);
    registerDeleteBin(server);
    registerRenameBin(server);
    registerMergeBins(server);
    registerWhatAmIMissing(server);
  },
  {
    serverInfo: { name: "waffles-camp-packing", version: "0.2.0" },
    capabilities: { tools: {} },
  },
  {
    basePath: "/api",
    maxDuration: 60,
    verboseLogs: process.env.NODE_ENV !== "production",
  },
);

// `required: false` lets `search_packing_list` run without a token while still validating any Bearer
// header that does arrive. Each oauth2 tool calls `requireAuthInfo(extra.authInfo)` itself.
export const mcpHandler = withMcpAuth(baseHandler, verifyToken, {
  required: false,
  resourceMetadataPath: "/.well-known/oauth-protected-resource",
});
