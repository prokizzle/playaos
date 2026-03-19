/**
 * Server-side auth helpers — thin wrappers around @clerk/nextjs/server.
 *
 * Use these in Server Components and server actions instead of
 * importing from @clerk/nextjs/server directly.
 */
export { auth, currentUser } from "@clerk/nextjs/server";
