import { parseFlowIds } from "./cli";
import { DEMO_FLOWS } from "./flows";
import { ASSETS_DIR, fileForFlow } from "./paths";
import { DEMO_DEFAULT_WAIT_MS, type DemoFlow } from "./types";
import fs from "node:fs/promises";

const formatTimestamp = (ms: number): string => {
  const totalSeconds = Math.floor(ms / 1000);
  const millis = ms % 1000;
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
};

const buildNarrationText = (flow: DemoFlow): string =>
  flow.steps.map((step, index) => `${index + 1}. ${step.title}\n${step.narration}`).join("\n\n");

const buildSrt = (flow: DemoFlow): string => {
  let cursorMs = 0;
  return flow.steps
    .map((step, index) => {
      const startMs = cursorMs;
      const durationMs = step.waitMs ?? DEMO_DEFAULT_WAIT_MS;
      const endMs = startMs + durationMs;
      cursorMs = endMs;
      return `${index + 1}\n${formatTimestamp(startMs)} --> ${formatTimestamp(endMs)}\n${step.narration}\n`;
    })
    .join("\n");
};

async function main() {
  await fs.mkdir(ASSETS_DIR, { recursive: true });
  const selectedFlowIds = new Set(parseFlowIds(process.argv));

  for (const flow of DEMO_FLOWS) {
    if (!selectedFlowIds.has(flow.id)) {
      continue;
    }
    const narrationPath = fileForFlow(ASSETS_DIR, flow.id, "txt");
    const srtPath = fileForFlow(ASSETS_DIR, flow.id, "srt");
    await fs.writeFile(narrationPath, `${flow.title}\n\n${buildNarrationText(flow)}\n`, "utf8");
    await fs.writeFile(srtPath, `${buildSrt(flow)}\n`, "utf8");
    console.log(`generated assets: ${flow.id}`);
  }
}

main().catch((error: unknown) => {
  console.error("asset generation failed", error);
  process.exitCode = 1;
});
