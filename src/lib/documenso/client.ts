import { Documenso } from "@documenso/sdk-typescript";

let client: Documenso | null = null;

export function getDocumensoClient(): Documenso {
  if (client) return client;

  const apiKey = process.env.DOCUMENSO_API_KEY;
  const serverURL = process.env.DOCUMENSO_HOST;

  if (!apiKey) {
    throw new Error("DOCUMENSO_API_KEY environment variable is not set");
  }

  if (!serverURL) {
    throw new Error("DOCUMENSO_HOST environment variable is not set");
  }

  client = new Documenso({
    apiKey,
    serverURL: `${serverURL}/api/v2`,
  });

  return client;
}

export function getDocumensoHost(): string {
  const host = process.env.DOCUMENSO_HOST;
  if (!host) {
    throw new Error("DOCUMENSO_HOST environment variable is not set");
  }
  return host;
}
