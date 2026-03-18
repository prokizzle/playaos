import { createTRPCReact } from "@trpc/react-query";

import type { AppRouter } from "../../../services/api/src/trpc/router";

/**
 * tRPC React Query hooks for Next.js apps.
 *
 * Usage: `api.profiles.list.useQuery()`, `api.shifts.create.useMutation()`, etc.
 */
export const api = createTRPCReact<AppRouter>();
