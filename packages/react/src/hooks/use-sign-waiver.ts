"use client";

import type { ApiClientError, WaiverSignPayload, WaiverSignResponse } from "@playaos/api-client";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";

import { usePlayaOSClient } from "../provider.js";
import { keys } from "../query-keys.js";

interface UseSignWaiverOptions {
  /** Pass a PlayaOS IdP JWT (PLA-573 Bearer path) to attribute the signature to a known profile. */
  accessToken?: string;
  /** Without an accessToken: the `signingToken` from the application submit response. */
  signingToken?: string;
}

export function useSignWaiver(
  options?: UseSignWaiverOptions,
): UseMutationResult<WaiverSignResponse, ApiClientError, WaiverSignPayload> {
  const client = usePlayaOSClient();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (payload: WaiverSignPayload) =>
      client.waivers.sign(payload, { accessToken: options?.accessToken, signingToken: options?.signingToken }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.waivers.all() });
    },
  });
}
