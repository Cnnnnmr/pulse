/**
 * tests/main/tray-build-menu.test.js
 *
 * v2.22 Task A1: 抽 buildMenu 纯函数 — 无 Electron 依赖,可单测.
 *
 * 注: 这个文件独立于 tests/main/tray.test.js (P4), 因为 P4 tests 走
 * vi.resetModules() + require.cache 注入 stub electron 的流程, 不能跟
 * ESM static import 共存. buildMenu 内部用 require('electron').shell, 但
 * 我们的测试只 click 4 个底部 action, 不走 shell 调用路径; 即便 require
 * 拿到的 electron 是真实 stub, click 不触发 shell 也没事.
 */
import { describe, it, expect, vi } from "vitest";
const { requireMain, requirePlatform, mainArtifactPath, platformArtifactPath } = require("../_setup/require-main.cjs");
const { _internal } = requireMain("tray");
const { buildMenu } = _internal;

describe("tray.buildMenu — 基础结构 (Task A1 refactor)", () => {
  it("results=[] 时: 显示 I7 summary (尚未检测) + 检查更新段头 + 底部 action + P10 主题 submenu", () => {
    const m = buildMenu({
      results: [],
      aiUsage: null,
    });
    const labels = m.map((i) => i.label).filter(Boolean);
    // I7: 顶部 summary → separator → 检查更新段头 → 底部 actions.
    // P10: 在打开面板后插入「主题」submenu (跟随系统/浅色/深色).
    expect(labels).toEqual([
      "🔔 Pulse · 尚未检测",
      "── 🔄 检查更新 · 尚未检查 ──",
      "打开面板",
      "主题",
      "检查 Pulse 新版本",
      "检查更新",
      "打开配置文件",
      "退出",
    ]);
  });

  it("提供 callbacks: 4 个底部 action 的 click 各自触发正确 callback", () => {
    const onOpenPanel = vi.fn();
    const onCheck = vi.fn();
    const onOpenConfig = vi.fn();
    const onQuit = vi.fn();
    const m = buildMenu({
      results: [],
      aiUsage: null,
      onOpenPanel,
      onCheck,
      onOpenConfig,
      onQuit,
    });
    m.find((i) => i.label === "打开面板").click();
    m.find((i) => i.label === "检查更新").click();
    m.find((i) => i.label === "打开配置文件").click();
    m.find((i) => i.label === "退出").click();
    expect(onOpenPanel).toHaveBeenCalledOnce();
    expect(onCheck).toHaveBeenCalledOnce();
    expect(onOpenConfig).toHaveBeenCalledOnce();
    expect(onQuit).toHaveBeenCalledOnce();
  });

  it("有 1 个更新: I7 summary + 检查更新段头 + 升级行 + 点击触发 onFocusUpdate", () => {
    const onFocusUpdate = vi.fn();
    const m = buildMenu({
      results: [
        {
          name: "Codex",
          installed_version: "26.609",
          latest_version: "26.611",
          has_update: true,
          status: "update_available",
          ts: Date.now(),
        },
      ],
      onFocusUpdate,
    });
    // I7 summary 行在 m[0]
    expect(m[0].label).toBe("🔔 Pulse · 1 应用 · 1 待升级");
    // m[1] separator, m[2] 检查更新段头
    expect(m[2].label).toBe("── 🔄 检查更新 (1 待升级) ──");
    const updateRow = m.find((i) => i.label && i.label.startsWith("Codex"));
    expect(updateRow.label).toContain("26.609");
    expect(updateRow.label).toContain("26.611");
    expect(updateRow.label).toContain("⬆️ 升级");
    updateRow.click();
    expect(onFocusUpdate).toHaveBeenCalledWith({
      rowName: "Codex",
      action: "upgrade",
    });
  });

  it("全部最新 (无 update): I7 summary + 检查更新段头 + 提示行", () => {
    const m = buildMenu({
      results: [
        {
          name: "Cursor",
          installed_version: "3.7.42",
          latest_version: "3.7.42",
          has_update: false,
          status: "up_to_date",
          ts: Date.now(),
        },
        {
          name: "Kimi",
          installed_version: "3.0.20",
          latest_version: "3.0.20",
          has_update: false,
          status: "up_to_date",
          ts: Date.now(),
        },
      ],
    });
    const labels = m.map((i) => i.label).filter(Boolean);
    // I7 summary → separator → 段头 + 提示行 → 4 actions
    expect(labels[0]).toBe("🔔 Pulse · 2 应用 · 全部最新");
    expect(labels[1]).toBe("── 🔄 检查更新 · 全部最新 (2) ──");
    expect(labels[2]).toBe('  点击"检查更新"手动刷新');
    expect(labels).toEqual([
      "🔔 Pulse · 2 应用 · 全部最新",
      "── 🔄 检查更新 · 全部最新 (2) ──",
      '  点击"检查更新"手动刷新',
      "打开面板",
      "主题",
      "检查 Pulse 新版本",
      "检查更新",
      "打开配置文件",
      "退出",
    ]);
  });
});

describe("tray.buildMenu — 📊 AI 用量段 (Task B2)", () => {
  it('两 provider 都 unconfigured → 整段只显示"未配置"', () => {
    const m = buildMenu({
      results: [],
      aiUsage: {
        minimax: { status: "unconfigured" },
        glm: { status: "unconfigured" },
      },
    });
    // 找 "未配置" 行 (在 AI section 中)
    const unconfiguredRow = m.find(
      (i) => i.label && i.label.trim() === "未配置",
    );
    expect(unconfiguredRow).toBeDefined();
  });

  it("minimax ok + glm unconfigured → 显示 MiniMax 行 (含 percent + remainLabel),GLM 不显示", () => {
    const m = buildMenu({
      results: [],
      aiUsage: {
        minimax: {
          status: "ok",
          percent: 72,
          remainLabel: "1.2h",
          fetchedAt: Date.now(),
        },
        glm: { status: "unconfigured" },
      },
    });
    const aiLines = m.filter(
      (i) =>
        i.label && (i.label.includes("MiniMax") || i.label.includes("GLM")),
    );
    expect(aiLines).toHaveLength(1);
    expect(aiLines[0].label).toContain("72%");
    expect(aiLines[0].label).toContain("1.2h");
  });

  it("aiUsage=null → 整段隐藏 (无 AI section 行)", () => {
    const m = buildMenu({ results: [] });
    const aiLines = m.filter(
      (i) =>
        i.label &&
        (i.label.includes("MiniMax") ||
          i.label.includes("GLM") ||
          i.label.trim() === "未配置"),
    );
    expect(aiLines).toHaveLength(0);
  });

  it("陈旧数据 (>1h) → 行尾 (Nh 前)", () => {
    const old = Date.now() - 2 * 60 * 60 * 1000; // 2h 前
    const m = buildMenu({
      results: [],
      aiUsage: {
        minimax: {
          status: "ok",
          percent: 80,
          remainLabel: "1h",
          fetchedAt: old,
        },
      },
    });
    const aiLines = m.filter((i) => i.label && i.label.includes("MiniMax"));
    expect(aiLines[0].label).toContain("(2h 前)");
  });
});

describe("tray.buildMenu — 主题切换 submenu (P10)", () => {
  it("themeMode=system → 跟随系统 radio 选中, 浅色/深色未选", () => {
    const m = buildMenu({ results: [], themeMode: "system" });
    const themeEntry = m.find((i) => i.label === "主题");
    expect(themeEntry).toBeDefined();
    expect(themeEntry.submenu).toHaveLength(3);
    expect(themeEntry.submenu[0]).toMatchObject({ label: "跟随系统", type: "radio", checked: true });
    expect(themeEntry.submenu[1]).toMatchObject({ label: "浅色", type: "radio", checked: false });
    expect(themeEntry.submenu[2]).toMatchObject({ label: "深色", type: "radio", checked: false });
  });

  it("themeMode=dark → 深色 radio 选中", () => {
    const m = buildMenu({ results: [], themeMode: "dark" });
    const themeEntry = m.find((i) => i.label === "主题");
    expect(themeEntry.submenu[2].checked).toBe(true);
    expect(themeEntry.submenu[0].checked).toBe(false);
  });

  it("点击 submenu → 触发 onThemeChange callback", () => {
    const onThemeChange = vi.fn();
    const m = buildMenu({ results: [], themeMode: "light", onThemeChange });
    const themeEntry = m.find((i) => i.label === "主题");
    themeEntry.submenu[2].click(); // 点深色
    expect(onThemeChange).toHaveBeenCalledWith("dark");
  });

  it("themeMode 缺省默认 'system'", () => {
    const m = buildMenu({ results: [] });
    const themeEntry = m.find((i) => i.label === "主题");
    expect(themeEntry.submenu[0].checked).toBe(true);
  });
});
