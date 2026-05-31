// Vercel function entry. tsup bundles this file (plus every @playa-os/*
// workspace dep) into ../api/[[...route]].js — see ../tsup.config.ts. The
// bundled .js is what Vercel ships and runs; the source .ts is never seen by
// Vercel's framework adapter, so no workspace .ts gets auto-compiled in place
// (which is what crashed api.playaos.app on every prior deploy).
import { handle } from "hono/vercel";

import { app } from "./index.js";

export const runtime = "nodejs";

const handler = handle(app);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
