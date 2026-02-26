"use client";

import { useEffect } from "react";

interface UserbackProviderProps {
  user: { id: string; name: string; email: string };
}

/**
 * Initializes the Userback feedback widget for admin users.
 * Only rendered when the current user has an admin role (checked in the server layout).
 */
export function UserbackProvider({ user }: UserbackProviderProps) {
  useEffect(() => {
    let mounted = true;

    import("@userback/widget").then(({ default: Userback }) => {
      if (!mounted) return;
      Userback("A-cJWgh278GaJH5ggMnNLE4Jww1", {
        user_data: {
          id: user.id,
          info: { name: user.name, email: user.email },
        },
      });
    });

    return () => {
      mounted = false;
    };
  }, [user.id, user.name, user.email]);

  return null;
}
