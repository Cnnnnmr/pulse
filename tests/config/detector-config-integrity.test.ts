/**
 * tests/config/detector-config-integrity.test.ts
 *
 * 2026-09-22 新增。守护 config.json ↔ detector/sanitize 之间的三条不变量。
 * 起因（都真实发生过）：
 *   1. `sanitizeConfig` 逐字段白名单复制 detector 配置 —— 漏列一个键就静默丢弃。
 *      实例：ZCode 的 `path_template` 被丢 → `electron_zip_probe` 恒探错 URL，源全死，
 *      而 validateConfig 仍报 valid、trace 里只有一行 ERR，没人发现。
 *   2. `detCfg.platform` 直接比 `process.platform` —— 11 处 winget_show 写成
 *      `"platform": "win"` → 恒不匹配 → 那些 detector 在 mac/Win 上都从未执行过。
 *   3. mac-only 的源（`.dmg` / `latest-mac.yml` / `darwin-` URL）没写
 *      `platform: darwin` → Windows 上会拿 mac 版本线当"最新"，且可能抢先 stop chain
 *      把真正的 winget 源挤掉。
 *
 * 这些测试全部只读 config.json，不触网。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { sanitizeConfig, VALID_DETECTOR_TYPES } from "../../src/config/schema.ts";

const CANONICAL_PLATFORMS = ["darwin", "win32"];

/** v3.6: mac-only 应用 (win32 上不发行) — win32 无源不算 gap. */
const MAC_ONLY_APPS = new Set(["Grok Bot", "magpie"]);

const raw = JSON.parse(fs.readFileSync(path.resolve("config.json"), "utf8"));
const clean = sanitizeConfig(raw);

/** mac-only 的 URL / 产物名特征 —— 命中即必须 gated darwin */
const MAC_ONLY_RE = /(?:^|[/\-_.])(mac|macos|darwin|osx)(?:[/\-_.]|$)|\.dmg(?:$|[?#])/i;

describe("config.json ↔ detector 接线完整性", () => {
  it("每个 detector 的配置键都能穿过 sanitizeConfig（白名单无漂移）", () => {
    const problems: string[] = [];
    for (const app of raw.apps) {
      const cleanApp = clean.apps.find((a: any) => a.name === app.name);
      if (!cleanApp) {
        problems.push(`${app.name}: 整个 app 被 sanitize 丢弃`);
        continue;
      }
      for (const det of app.detectors) {
        const cleanDet = cleanApp.detectors.find((d: any) => d.type === det.type);
        if (!cleanDet) {
          problems.push(
            `${app.name}/${det.type}: detector 被丢弃（type 不在 VALID_DETECTOR_TYPES？）`,
          );
          continue;
        }
        for (const key of Object.keys(det)) {
          if (!(key in cleanDet)) {
            problems.push(
              `${app.name}/${det.type}: 字段 '${key}' 被 sanitize 静默丢弃 —— 若 detector 会读它，必须加进 schema.ts 的白名单`,
            );
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("config 里用到的 detector type 全部在 VALID_DETECTOR_TYPES 内", () => {
    const used = new Set<string>();
    for (const app of raw.apps) {
      for (const det of app.detectors) used.add(det.type);
    }
    const unknown = [...used].filter((t) => !VALID_DETECTOR_TYPES.has(t));
    expect(unknown).toEqual([]);
  });

  it("platform 只写规范值 darwin / win32（不写 win / mac / macos）", () => {
    const bad: string[] = [];
    for (const app of raw.apps) {
      for (const det of app.detectors) {
        if (det.platform != null && !CANONICAL_PLATFORMS.includes(det.platform)) {
          bad.push(`${app.name}/${det.type}: platform='${det.platform}'`);
        }
      }
      for (const src of app.version_sources || []) {
        if (src.platform != null && !CANONICAL_PLATFORMS.includes(src.platform)) {
          bad.push(`${app.name}/version_sources: platform='${src.platform}'`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("每个 app 在 darwin 与 win32 上各至少有一个有效源", () => {
    const gaps: string[] = [];
    for (const app of raw.apps) {
      for (const platform of CANONICAL_PLATFORMS) {
        if (platform === "win32" && MAC_ONLY_APPS.has(app.name)) continue;
        const effective = app.detectors.filter(
          (d: any) => !d.platform || d.platform === platform,
        );
        if (effective.length === 0) gaps.push(`${app.name}: ${platform} 无可用 detector`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it("mac-only 的源必须带 platform='darwin'", () => {
    const leaked: string[] = [];
    for (const app of raw.apps) {
      for (const det of app.detectors) {
        const haystack = [det.url, det.baseUrl, det.path_template].filter(Boolean).join(" ");
        if (!haystack) continue;
        if (MAC_ONLY_RE.test(haystack) && det.platform !== "darwin") {
          leaked.push(
            `${app.name}/${det.type}: URL 是 mac-only（${det.url || det.baseUrl}）但 platform=${det.platform ?? "未设置"}`,
          );
        }
      }
    }
    expect(leaked).toEqual([]);
  });

  it("enrich_only 的 detector 必须排在首位（否则拿不到 changelog）", () => {
    const misordered: string[] = [];
    for (const app of raw.apps) {
      const idx = app.detectors.findIndex((d: any) => d.enrich_only === true);
      if (idx > 0) {
        misordered.push(`${app.name}: enrich_only detector 在第 ${idx + 1} 位`);
      }
    }
    expect(misordered).toEqual([]);
  });

  it("magpie / DeepSeek Harness / Agent2API 使用各自的官方更新源", () => {
    const byName = new Map(raw.apps.map((app: any) => [app.name, app]));

    expect(byName.get("magpie").detectors).toContainEqual({
      type: "github_release",
      url: "https://api.github.com/repos/yetone/magpie/releases/latest",
      platform: "darwin",
    });
    expect(byName.get("DeepSeek Harness").detectors).toContainEqual({
      type: "electron_yml",
      url: "https://download.deepseek.com/dsh-desk/feeds/mac-{arch}/nightly-mac.yml",
      platform: "darwin",
    });
    expect(byName.get("Agent2API").detectors).toContainEqual({
      type: "github_release",
      url: "https://api.github.com/repos/Agent2Builder/agent2api-releases/releases/latest",
    });
    expect(byName.get("T3 Code").detectors).toContainEqual({
      type: "github_release",
      url: "https://api.github.com/repos/pingdotgg/t3code/releases/latest",
    });
  });
});
