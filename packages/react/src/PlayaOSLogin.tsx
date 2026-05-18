"use client";

import { type ReactNode, useCallback } from "react";

interface PlayaOSLoginProps {
  clientId: string;
  slug: string;
  returnTo: string;
  authBaseUrl?: string;
  className?: string;
  children?: ReactNode;
}

async function createPkce(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
  const state = crypto.randomUUID();
  return { verifier, challenge, state };
}

/**
 * Drop-in "Sign in with PlayaOS" button (PLA-573 T23).
 *
 * Renders a button that, on click, generates a PKCE verifier+challenge pair,
 * persists them to sessionStorage, and redirects to the PlayaOS IdP login
 * endpoint at `${authBaseUrl ?? "https://auth.playaos.app"}/c/{slug}/login`.
 * The user lands back at `returnTo` with `?code=…&state=…` for the
 * companion `usePlayaOSAuth` hook to consume.
 */
export function PlayaOSLogin(props: PlayaOSLoginProps) {
  const onClick = useCallback(async () => {
    const { verifier, challenge, state } = await createPkce();
    sessionStorage.setItem("playaos_pkce_verifier", verifier);
    sessionStorage.setItem("playaos_state", state);
    sessionStorage.setItem("playaos_redirect_uri", props.returnTo);
    const base = props.authBaseUrl ?? "https://auth.playaos.app";
    const url = new URL(`${base}/c/${encodeURIComponent(props.slug)}/login`);
    url.searchParams.set("return_to", props.returnTo);
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("mode", "exchange");
    url.searchParams.set("client_id", props.clientId);
    window.location.assign(url.toString());
  }, [props.clientId, props.slug, props.returnTo, props.authBaseUrl]);

  return (
    <button type="button" className={props.className} onClick={onClick}>
      {props.children ?? "Sign in"}
    </button>
  );
}
