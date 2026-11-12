/**
 * tests/_setup/require-main.cjs
 *
 * Phase 3 Batch 9b: load migrated main/platform/utils/config/detectors/ai
 * + ai-sessions/ai-usage/workers/release-notes modules from dist-test per-file .cjs
 * (built by build-main-ts globalSetup).
 *
 * v3.4: metals/funds/stocks (投资模块) 已移除 — requireMetals/requireFunds/
 * requireStocks helper 同步删除。
 *
 * Usage (CJS test or createRequire):
 *   const { requireMain, requirePlatform, requireUtils, requireConfig, requireDetector, requireAi, requireAiSessions, requireAiUsage, requireWorkers, requireReleaseNotes } = require("../_setup/require-main.cjs");
 *   const { getLeaderboard } = requireMain("ai-leaderboard/aggregator");
 *   const win = requirePlatform("windows");
 *   const { cleanVersion } = requireUtils("version-utils");
 *   const category = requireConfig("category");
 *   const { Detector } = requireDetector("base");
 *   const { chatCompletion } = requireAi("shared-llm");
 *   const { TaskSummaryEngine } = requireAiSessions("engine");
 *   const { detectUsageAnomaly } = requireAiUsage("anomaly-detect");
 *   const { WorkerPool } = requireWorkers("pool");
 *   const { readReleaseNotes } = requireReleaseNotes("loader");
 */
const path = require("node:path");

const rootDir = path.resolve(__dirname, "..", "..");
const outMainDir = path.join(rootDir, "dist-test", "main", "per-file");
const outPlatformDir = path.join(rootDir, "dist-test", "platform");
const outUtilsDir = path.join(rootDir, "dist-test", "utils");
const outConfigDir = path.join(rootDir, "dist-test", "config");
const outDetectorsDir = path.join(rootDir, "dist-test", "detectors");
const outAiDir = path.join(rootDir, "dist-test", "ai");
const outAiSessionsDir = path.join(rootDir, "dist-test", "ai-sessions");
const outAiUsageDir = path.join(rootDir, "dist-test", "ai-usage");
const outWorkersDir = path.join(rootDir, "dist-test", "workers");
const outReleaseNotesDir = path.join(rootDir, "dist-test", "release-notes");

function cleanRel(rel, fallback) {
  return String(rel || fallback || "")
    .replace(/^\//, "")
    .replace(/\.cjs$/, "")
    .replace(/\.ts$/, "")
    .replace(/\.js$/, "");
}

function requireMain(rel) {
  return require(path.join(outMainDir, cleanRel(rel) + ".cjs"));
}

function requirePlatform(rel) {
  return require(path.join(outPlatformDir, cleanRel(rel, "index") + ".cjs"));
}

function requireUtils(rel) {
  return require(path.join(outUtilsDir, cleanRel(rel) + ".cjs"));
}

function requireConfig(rel) {
  return require(path.join(outConfigDir, cleanRel(rel) + ".cjs"));
}

function requireDetector(rel) {
  return require(path.join(outDetectorsDir, cleanRel(rel) + ".cjs"));
}

function requireAi(rel) {
  return require(path.join(outAiDir, cleanRel(rel) + ".cjs"));
}

function requireAiSessions(rel) {
  return require(path.join(outAiSessionsDir, cleanRel(rel) + ".cjs"));
}

function requireAiUsage(rel) {
  return require(path.join(outAiUsageDir, cleanRel(rel) + ".cjs"));
}

function requireWorkers(rel) {
  return require(path.join(outWorkersDir, cleanRel(rel) + ".cjs"));
}

function requireReleaseNotes(rel) {
  return require(path.join(outReleaseNotesDir, cleanRel(rel) + ".cjs"));
}

function mainArtifactPath(rel) {
  return path.join(outMainDir, cleanRel(rel) + ".cjs");
}

function platformArtifactPath(rel) {
  return path.join(outPlatformDir, cleanRel(rel, "index") + ".cjs");
}

function utilsArtifactPath(rel) {
  return path.join(outUtilsDir, cleanRel(rel) + ".cjs");
}

function configArtifactPath(rel) {
  return path.join(outConfigDir, cleanRel(rel) + ".cjs");
}

function detectorArtifactPath(rel) {
  return path.join(outDetectorsDir, cleanRel(rel) + ".cjs");
}

function aiArtifactPath(rel) {
  return path.join(outAiDir, cleanRel(rel) + ".cjs");
}

function aiSessionsArtifactPath(rel) {
  return path.join(outAiSessionsDir, cleanRel(rel) + ".cjs");
}

function aiUsageArtifactPath(rel) {
  return path.join(outAiUsageDir, cleanRel(rel) + ".cjs");
}

function workersArtifactPath(rel) {
  return path.join(outWorkersDir, cleanRel(rel) + ".cjs");
}

function releaseNotesArtifactPath(rel) {
  return path.join(outReleaseNotesDir, cleanRel(rel) + ".cjs");
}

module.exports = {
  requireMain,
  requirePlatform,
  requireUtils,
  requireConfig,
  requireDetector,
  requireAi,
  requireAiSessions,
  requireAiUsage,
  requireWorkers,
  requireReleaseNotes,
  mainArtifactPath,
  platformArtifactPath,
  utilsArtifactPath,
  configArtifactPath,
  detectorArtifactPath,
  aiArtifactPath,
  aiSessionsArtifactPath,
  aiUsageArtifactPath,
  workersArtifactPath,
  releaseNotesArtifactPath,
};
