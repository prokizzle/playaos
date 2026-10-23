import { parseFlowIds } from "./cli";
import { getFlowById } from "./flows";
import { ASSETS_DIR, fileForFlow } from "./paths";
import fs from "node:fs/promises";

const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;
const ELEVENLABS_VOICE_ID = process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
const ELEVENLABS_MODEL_ID = process.env.ELEVENLABS_MODEL_ID || "eleven_monolingual_v1";
const ELEVENLABS_TIMEOUT_MS = 60_000;

const generateVoiceover = async (flowId: string): Promise<void> => {
  if (!ELEVENLABS_API_KEY) {
    return;
  }

  const flow = getFlowById(flowId);
  const narrationPath = fileForFlow(ASSETS_DIR, flow.id, "txt");
  const outputAudioPath = fileForFlow(ASSETS_DIR, flow.id, "mp3");

  const narrationText = await fs.readFile(narrationPath, "utf8");
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}`, {
    signal: AbortSignal.timeout(ELEVENLABS_TIMEOUT_MS),
    method: "POST",
    headers: {
      "xi-api-key": ELEVENLABS_API_KEY,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: narrationText,
      model_id: ELEVENLABS_MODEL_ID,
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.75,
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`ElevenLabs TTS failed for ${flowId}: ${response.status} ${body}`);
  }

  const audioBuffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(outputAudioPath, audioBuffer);
  console.log(`generated voiceover: ${flow.id} -> ${outputAudioPath}`);
};

const main = async (): Promise<void> => {
  await fs.mkdir(ASSETS_DIR, { recursive: true });
  if (!ELEVENLABS_API_KEY) {
    return;
  }
  const flowIds = parseFlowIds(process.argv);
  for (const flowId of flowIds) {
    await generateVoiceover(flowId);
  }
};

main().catch((error: unknown) => {
  console.error("voiceover generation failed", error);
  process.exitCode = 1;
});
