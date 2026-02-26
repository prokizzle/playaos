/**
 * Generate placeholder/fallback artwork using AWS Bedrock (Titan or Nova).
 *
 * Uses AWS profile "bedrock" by default. Generates:
 *   - icon.webp, icon-512.webp  — camp logo (512×512)
 *   - apple-icon.webp            — Apple touch icon (512×512)
 *   - hero-playa.webp            — Landing hero (1152×768)
 *   - summer-camp-hero-default.webp — Default hero when event has no hero_image_url
 *
 * These are written to public/ and used by default for generic camp content.
 *
 * Prerequisites:
 *   - AWS CLI configured with a profile named "bedrock" (or set AWS_PROFILE).
 *   - Bedrock access to Titan Image Generator and/or Nova Canvas in your region.
 *
 * Usage:
 *   AWS_PROFILE=bedrock npx tsx scripts/generate-placeholder-assets.ts
 *   npx tsx scripts/generate-placeholder-assets.ts --model nova
 *   npx tsx scripts/generate-placeholder-assets.ts --dry-run
 */

import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";
import sharp from "sharp";

const PROFILE = process.env.AWS_PROFILE ?? "bedrock";
const DRY_RUN = process.argv.includes("--dry-run");
const MODEL_ARG = process.argv.find((a) => a.startsWith("--model="));
const MODEL = MODEL_ARG?.slice("--model=".length) ?? "titan";

const PUBLIC_DIR = "public";

const TITAN_MODEL_ID = "amazon.titan-image-generator-v1";
const NOVA_MODEL_ID = "amazon.nova-canvas-v1:0";

interface AssetSpec {
  filename: string;
  prompt: string;
  width: number;
  height: number;
  negativeText?: string;
  /** Nova Canvas only: e.g. PHOTOREALISM */
  style?: string;
}

const ASSETS: AssetSpec[] = [
  {
    filename: "icon.webp",
    prompt:
      "Minimalist abstract logo or icon for a community camp, friendly and inclusive, simple shapes, warm colors, suitable for app icon, no text",
    width: 512,
    height: 512,
    negativeText: "text, letters, words, complex, cluttered",
  },
  {
    filename: "apple-icon.webp",
    prompt:
      "Minimalist abstract logo for a community camp app, friendly and inclusive, simple shapes, warm colors, square, suitable for Apple touch icon",
    width: 512,
    height: 512,
    negativeText: "text, letters, words",
  },
  {
    filename: "hero-playa.webp",
    prompt:
      "Wide angle photorealistic photo of a pickleball court on the playa at Burning Man: flat desert dust, white lines marking the court, net, empty playa and sky, golden hour light, no people, dramatic sky",
    width: 1152,
    height: 768,
    negativeText: "cacti, cactus, trees, plants, greenery, text, logos, watermarks",
    style: "PHOTOREALISM",
  },
  {
    filename: "summer-camp-hero-default.webp",
    prompt:
      "Wide banner image for a summer camp or community event: outdoor gathering, tents and activities, warm and welcoming, golden hour, participatory community vibe",
    width: 1152,
    height: 768,
    negativeText: "text, logos, watermarks",
  },
];

function buildTitanBody(spec: AssetSpec): string {
  return JSON.stringify({
    taskType: "TEXT_IMAGE",
    textToImageParams: {
      text: spec.prompt,
      ...(spec.negativeText && { negativeText: spec.negativeText }),
    },
    imageGenerationConfig: {
      numberOfImages: 1,
      width: spec.width,
      height: spec.height,
      cfgScale: 8,
      seed: 42,
    },
  });
}

function buildNovaBody(spec: AssetSpec): string {
  return JSON.stringify({
    taskType: "TEXT_IMAGE",
    textToImageParams: {
      text: spec.prompt,
      ...(spec.negativeText && { negativeText: spec.negativeText }),
      ...(spec.style && { style: spec.style }),
    },
    imageGenerationConfig: {
      numberOfImages: 1,
      width: spec.width,
      height: spec.height,
      cfgScale: 6.5,
      seed: 42,
    },
  });
}

async function generateImage(
  client: BedrockRuntimeClient,
  spec: AssetSpec,
  modelId: string,
  buildBody: (s: AssetSpec) => string
): Promise<Buffer> {
  const body = buildBody(spec);
  const command = new InvokeModelCommand({
    modelId,
    contentType: "application/json",
    accept: "application/json",
    body: new TextEncoder().encode(body),
  });

  const response = await client.send(command);
  if (!response.body) throw new Error("No response body");
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    chunks.push(chunk as unknown as Uint8Array);
  }
  const out = Buffer.concat(chunks);
  const parsed = JSON.parse(out.toString("utf-8")) as { images?: string[]; error?: string };
  if (parsed.error) throw new Error(`Bedrock error: ${parsed.error}`);
  const b64 = parsed.images?.[0];
  if (!b64) throw new Error("No image in response");
  return Buffer.from(b64, "base64");
}

async function main() {
  if (DRY_RUN) {
    console.log("Dry run. Would generate with profile=%s model=%s:", PROFILE, MODEL);
    for (const a of ASSETS) {
      console.log("  %s (%dx%d) – %s", a.filename, a.width, a.height, a.prompt.slice(0, 50) + "…");
    }
    return;
  }

  const modelId = MODEL === "nova" ? NOVA_MODEL_ID : TITAN_MODEL_ID;
  const buildBody = MODEL === "nova" ? buildNovaBody : buildTitanBody;

  const client = new BedrockRuntimeClient({
    region: process.env.AWS_REGION ?? "us-east-1",
  });

  if (!existsSync(PUBLIC_DIR)) {
    mkdirSync(PUBLIC_DIR, { recursive: true });
  }

  console.log("Using AWS profile %s, model %s (%s)", PROFILE, MODEL, modelId);

  for (const spec of ASSETS) {
    process.stdout.write(`Generating ${spec.filename} ... `);
    try {
      const pngBuffer = await generateImage(client, spec, modelId, buildBody);
      const webpBuffer = await sharp(pngBuffer)
        .webp({ quality: 85 })
        .toBuffer();
      const outPath = `${PUBLIC_DIR}/${spec.filename}`;
      writeFileSync(outPath, webpBuffer);
      console.log("ok -> %s", outPath);
      // Use same icon for icon-512.webp (app expects both)
      if (spec.filename === "icon.webp") {
        writeFileSync(`${PUBLIC_DIR}/icon-512.webp`, webpBuffer);
        console.log("  (copied to icon-512.webp)");
      }
    } catch (err) {
      console.log("failed");
      throw err;
    }
  }

  console.log("Done. Placeholder assets are in %s/ and used by default for generic camp content.", PUBLIC_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
