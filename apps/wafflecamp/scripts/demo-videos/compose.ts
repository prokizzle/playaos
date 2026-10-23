import { parseFlowIds } from "./cli";
import { getFlowById } from "./flows";
import { ASSETS_DIR, COMPOSITES_DIR, fileForFlow, RECORDINGS_DIR } from "./paths";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";

const runFfmpeg = async (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}`));
      }
    });
  });

const toSubtitleFilterPath = (filePath: string): string => {
  const normalized = filePath.replace(/\\/g, "/");
  return normalized
    .replace(/ /g, "\\ ")
    .replace(/:/g, "\\:")
    .replace(/,/g, "\\,")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/'/g, "\\'");
};

const composeFlow = async (flowId: string): Promise<void> => {
  const flow = getFlowById(flowId);
  const sourceVideo = fileForFlow(RECORDINGS_DIR, flow.id, "webm");
  const subtitles = fileForFlow(ASSETS_DIR, flow.id, "srt");
  const voiceover = fileForFlow(ASSETS_DIR, flow.id, "mp3");
  const outputVideo = fileForFlow(COMPOSITES_DIR, flow.id, "mp4");

  await fs.access(sourceVideo).catch((error) => {
    throw new Error(`Missing recording for flow "${flowId}" at ${sourceVideo}: ${String(error)}`);
  });
  await fs.access(subtitles).catch((error) => {
    throw new Error(`Missing subtitles for flow "${flowId}" at ${subtitles}: ${String(error)}`);
  });
  const hasVoiceover = await fs
    .access(voiceover)
    .then(() => true)
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        return false;
      }
      throw new Error(`Unable to access voiceover for flow "${flowId}" at ${voiceover}: ${String(error)}`);
    });

  const burnInArgs = [
    "-y",
    "-i",
    sourceVideo,
    ...(hasVoiceover ? ["-i", voiceover] : []),
    "-vf",
    `subtitles=filename=${toSubtitleFilterPath(subtitles)}`,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    ...(hasVoiceover ? ["-c:a", "aac", "-b:a", "192k", "-shortest"] : ["-an"]),
    outputVideo,
  ];

  try {
    await runFfmpeg(burnInArgs);
  } catch (burnInError) {
    // Some ffmpeg builds do not include the subtitles filter; use a soft subtitle track fallback.
    const softSubtitleArgs = [
      "-y",
      "-i",
      sourceVideo,
      ...(hasVoiceover ? ["-i", voiceover] : []),
      "-i",
      subtitles,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      ...(hasVoiceover ? ["-c:a", "aac", "-b:a", "192k"] : ["-an"]),
      "-c:s",
      "mov_text",
      "-metadata:s:s:0",
      "language=eng",
      ...(hasVoiceover ? ["-shortest"] : []),
      outputVideo,
    ];

    try {
      await runFfmpeg(softSubtitleArgs);
    } catch {
      throw burnInError;
    }
  }

  console.log(`composited flow: ${flow.id} -> ${outputVideo}`);
};

const main = async (): Promise<void> => {
  await fs.mkdir(COMPOSITES_DIR, { recursive: true });
  const flowIds = parseFlowIds(process.argv);
  for (const flowId of flowIds) {
    await composeFlow(flowId);
  }
};

main().catch((error: unknown) => {
  console.error("composition failed", error);
  process.exitCode = 1;
});
