interface SessionUserLike {
  id?: string | null;
}

interface SessionLike {
  user?: SessionUserLike | null;
}

interface AuthStateLike {
  session?: SessionLike | null;
}

export function selectSessionUserId(state: AuthStateLike): string | undefined {
  return state.session?.user?.id ?? undefined;
}

export function selectSessionUserIdOrEmpty(state: AuthStateLike): string {
  return selectSessionUserId(state) ?? '';
}
