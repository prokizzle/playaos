import { Hono } from "hono";

/** Historical reference-data URLs remain explicit tombstones; MCP is the supported reader. */
export const publicPlaya = new Hono();
publicPlaya.all("*", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ error: "Burning Man discovery moved to MCP", code: "BURNING_MAN_DISCOVERY_RETIRED" }, 410);
});
