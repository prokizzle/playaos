import { exportJWK, exportPKCS8, generateKeyPair } from "jose";

async function main() {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = `auth-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  publicJwk.alg = "ES256";
  publicJwk.use = "sig";
  const privatePem = await exportPKCS8(privateKey);

  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log("=== PUBLIC JWK (set AUTH_JWT_PUBLIC_JWK in apps/auth env) ===");
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log(JSON.stringify(publicJwk));
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log("\n=== PRIVATE KEY (set AUTH_JWT_PRIVATE_KEY in apps/auth env) ===");
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log(privatePem);
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console.log(`\n=== AUTH_JWT_KID === ${publicJwk.kid}`);
}

main().catch((err) => {
  // biome-ignore lint/suspicious/noConsole: CLI script error output
  console.error(err);
  process.exit(1);
});
