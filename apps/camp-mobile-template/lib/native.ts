// Wires the real native modules into the pure auth and API clients. Built once, from the validated
// configuration; null when the app is not configured (the screens then show a setup notice).
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';

import { createSiteApi, type SiteApi } from './api';
import { CampAuth } from './auth';
import { appConfig } from './env';
import { createChunkedStore } from './token-store';

WebBrowser.maybeCompleteAuthSession();

const secureOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

function build(): { auth: CampAuth; api: SiteApi } | null {
  if (!appConfig.ok) return null;
  const { config } = appConfig;
  const store = createChunkedStore({
    getItemAsync: (key) => SecureStore.getItemAsync(key, secureOptions),
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, secureOptions),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, secureOptions),
  });
  const auth = new CampAuth(config, {
    store,
    crypto: {
      randomBytes: (length) => Crypto.getRandomBytesAsync(length),
      sha256Base64: (input) =>
        Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
          encoding: Crypto.CryptoEncoding.BASE64,
        }),
    },
    openAuthSession: (url, redirectUri) => WebBrowser.openAuthSessionAsync(url, redirectUri),
    fetch: (url, init) => fetch(url, init),
  });
  const api = createSiteApi({
    siteUrl: config.siteUrl,
    fetch: (url, init) => fetch(url, init),
    getAccessToken: () => auth.getAccessToken(),
  });
  return { auth, api };
}

export const services = build();
