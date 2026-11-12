/**
 * tests/workers/detector-chain-platform-normalize.test.ts
 *
 * 2026-09-22 新增：platform 别名归一化的行为锁。
 *
 * 历史 bug：`detCfg.platform` 直接和 `process.platform`（`win32`）比较，
 * config 里写 `"platform": "win"` 的 detector **在 mac 和 Windows 上都被跳过**
 * 且不报错（trace 只留一行 skipped）。11 个 winget_show 因此从未执行过。
 *
 * 现有 tests/workers/detector-chain-platform.test.ts 只 grep 源码字符串，
 * 抓不住这类静默失效 —— 这里直接跑 chain 断言行为。
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { workersArtifactPath, detectorArtifactPath } = require("../_setup/require-main.cjs");

// 先 stub circuit-breaker storage（防读写真 state.json），再加载 chain。
const cbPath = detectorArtifactPath("circuit-breaker-storage");
require.cache[cbPath] = {
  id: cbPath,
  filename: cbPath,
  loaded: true,
  exports: {
    loadBreakers: async () => ({}),
    upsertBreaker: async () => {},
    snapshot: (b: any) => b,
    saveBreakers: async () => {},
    getBreaker: () => null,
    removeBreaker: async () => {},
  },
};

const chainPath = workersArtifactPath("detector-chain");
const { runDetectorChain, normalizePlatform } = require(chainPath);

/** 假 http：api_json 只调 get()，返回固定 JSON。 */
const fakeHttp = {
  async get() {
    return { status: 200, body: JSON.stringify({ version: "1.2.3" }), headers: {} };
  },
};

function appWith(platform: string | undefined) {
  const det: any = { type: "api_json", url: "https://example.test/update" };
  if (platform !== undefined) det.platform = platform;
  return { name: "ProbeApp", bundle: "Probe.app", detectors: [det] };
}

async function run(detPlatform: string | undefined, currentPlatform: string) {
  return runDetectorChain(appWith(detPlatform), {
    arch: "arm64",
    platform: currentPlatform,
    http: fakeHttp,
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    incremental: null,
    forceRefresh: true,
  });
}

describe("detector-chain platform 别名归一化", () => {
  it.each([
    ["win", "win32"],
    ["windows", "win32"],
    ["win32", "win32"],
    ["mac", "darwin"],
    ["macos", "darwin"],
    ["osx", "darwin"],
    ["darwin", "darwin"],
  ])("normalizePlatform('%s') === '%s'", (input, expected) => {
    expect(normalizePlatform(input)).toBe(expected);
  });

  it("未知 / 非字符串原样返回（不炸）", () => {
    expect(normalizePlatform("linux")).toBe("linux");
    expect(normalizePlatform(undefined)).toBe(undefined);
    expect(normalizePlatform("  WIN  ")).toBe("win32");
  });

  it("detCfg.platform='win' 在 win32 上**会执行**（修复前被静默跳过）", async () => {
    const out = await run("win", "win32");
    expect(out.trace.some((t: any) => t.skipped === "platform")).toBe(false);
    expect(out.result && out.result.version).toBe("1.2.3");
  });

  it("detCfg.platform='macos' 在 darwin 上会执行", async () => {
    const out = await run("macos", "darwin");
    expect(out.trace.some((t: any) => t.skipped === "platform")).toBe(false);
    expect(out.result && out.result.version).toBe("1.2.3");
  });

  it("真正跨平台的组合仍然被跳过", async () => {
    const skippedOnMac = await run("win", "darwin");
    expect(skippedOnMac.trace.some((t: any) => t.skipped === "platform")).toBe(true);
    expect(skippedOnMac.result).toBe(null);

    const skippedOnWin = await run("darwin", "win32");
    expect(skippedOnWin.trace.some((t: any) => t.skipped === "platform")).toBe(true);
    expect(skippedOnWin.result).toBe(null);
  });

  it("不写 platform 的 detector 在任何平台都跑", async () => {
    for (const p of ["darwin", "win32"]) {
      const out = await run(undefined, p);
      expect(out.result && out.result.version).toBe("1.2.3");
    }
  });
});
