import { authMiddleware } from "@playa-os/auth";

export default authMiddleware({
  publicRoutes: ["/login", "/login/sso-callback"],
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
