import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const coveragePath = path.join(root, "coverage", "coverage-final.json");
const ratchetPath = path.join(root, "coverage", "ratchet.json");
const metrics = ["statements", "branches", "functions", "lines"];

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      throw new Error(`${label} not found.`);
    }
    throw new Error(`${label} is not valid JSON.`);
  }
}

function pct(covered, total) {
  return total === 0 ? 100 : Math.floor((covered / total) * 10000) / 100;
}

function validateRatchet(ratchet) {
  if (ratchet === null || typeof ratchet !== "object" || Array.isArray(ratchet)) {
    throw new Error("coverage/ratchet.json must contain a JSON object.");
  }

  if (ratchet.global === null || typeof ratchet.global !== "object" || Array.isArray(ratchet.global)) {
    throw new Error("coverage/ratchet.json must contain a global object.");
  }

  for (const metric of metrics) {
    if (!Object.hasOwn(ratchet.global, metric)) {
      throw new Error(`coverage/ratchet.json is missing global.${metric}.`);
    }

    if (
      typeof ratchet.global[metric] !== "number" ||
      !Number.isFinite(ratchet.global[metric]) ||
      ratchet.global[metric] < 0 ||
      ratchet.global[metric] > 100
    ) {
      throw new Error(`coverage/ratchet.json global.${metric} must be a number between 0 and 100.`);
    }
  }

  return ratchet;
}

function summarizeCoverage(coverage) {
  const totals = {
    statements: { covered: 0, total: 0 },
    branches: { covered: 0, total: 0 },
    functions: { covered: 0, total: 0 },
    lines: { covered: 0, total: 0 },
  };

  for (const fileCoverage of Object.values(coverage)) {
    const statements = Object.values(fileCoverage.s);
    totals.statements.total += statements.length;
    totals.statements.covered += statements.filter((count) => count > 0).length;

    const functions = Object.values(fileCoverage.f);
    totals.functions.total += functions.length;
    totals.functions.covered += functions.filter((count) => count > 0).length;

    const branches = Object.values(fileCoverage.b).flat();
    totals.branches.total += branches.length;
    totals.branches.covered += branches.filter((count) => count > 0).length;

    const lineNumbers = new Map();
    for (const [statementId, location] of Object.entries(fileCoverage.statementMap)) {
      const line = location.start.line;
      const current = lineNumbers.get(line) ?? 0;
      lineNumbers.set(line, current + fileCoverage.s[statementId]);
    }
    const lineCounts = [...lineNumbers.values()];
    totals.lines.total += lineCounts.length;
    totals.lines.covered += lineCounts.filter((count) => count > 0).length;
  }

  return {
    statements: pct(totals.statements.covered, totals.statements.total),
    branches: pct(totals.branches.covered, totals.branches.total),
    functions: pct(totals.functions.covered, totals.functions.total),
    lines: pct(totals.lines.covered, totals.lines.total),
  };
}

if (!fs.existsSync(coveragePath)) {
  throw new Error("coverage/coverage-final.json not found. Run pnpm test:coverage first.");
}

if (!fs.existsSync(ratchetPath)) {
  throw new Error("coverage/ratchet.json not found. Add the ratchet baseline before running this script.");
}

const actual = summarizeCoverage(readJson(coveragePath, "coverage/coverage-final.json"));
const ratchet = validateRatchet(readJson(ratchetPath, "coverage/ratchet.json"));
const failures = [];

for (const metric of metrics) {
  const minimum = ratchet.global[metric];
  if (actual[metric] < minimum) {
    failures.push(`${metric}: ${actual[metric]}% is below ratchet ${minimum}%`);
  }
}

console.log("Coverage ratchet:");
for (const metric of metrics) {
  console.log(
    `  ${metric.padEnd(10)} actual ${String(actual[metric]).padStart(6)}% >= ratchet ${ratchet.global[metric]}%`,
  );
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
