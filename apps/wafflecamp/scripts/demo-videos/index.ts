import { spawn } from "node:child_process";

const runStep = async (command: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} ${args.join(" ")} exited with code ${code}`));
      }
    });
  });

const forwardedArgs = process.argv.slice(2);
const forwardedScriptArgs = forwardedArgs.length > 0 ? ["--", ...forwardedArgs] : [];

const main = async (): Promise<void> => {
  await runStep("pnpm", ["demo:videos:assets", ...forwardedScriptArgs]);
  await runStep("pnpm", ["demo:videos:voiceover", ...forwardedScriptArgs]);
  await runStep("pnpm", ["demo:videos:record", ...forwardedScriptArgs]);
  await runStep("pnpm", ["demo:videos:compose", ...forwardedScriptArgs]);
};

main().catch((error: unknown) => {
  console.error("demo video pipeline failed", error);
  process.exitCode = 1;
});
