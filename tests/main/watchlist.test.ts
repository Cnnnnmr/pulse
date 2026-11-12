/**
 * tests/main/watchlist.test.js
 *
 * I2 v1 + v2 — app / keyword checkers (v3.4: fund/metal checkers 已随投资模块移除).
 */

import { describe, it, expect, vi } from "vitest";
import { createRequire } from "module";

const _require = createRequire(import.meta.url);
const { requireMain, requirePlatform, mainArtifactPath, platformArtifactPath } = _require("../_setup/require-main.cjs");

const {
  checkWatchlistUpdatesPure,
  checkWatchlistUpdates,
  checkWatchlistKeywordUpdatesPure,
  checkWatchlistKeywordUpdates,
} = requireMain("watchlist");

const appItem = (ref, lastNotifiedVersion = null) => ({
  type: "app",
  ref,
  addedAt: 1,
  lastNotifiedVersion,
});

describe("checkWatchlistUpdatesPure (app)", () => {
  it("空 watchlist → 0/0/[]", () => {
    expect(checkWatchlistUpdatesPure([], [])).toEqual({
      checked: 0,
      notified: 0,
      items: [],
      baselines: [],
    });
  });

  it("pinned app 有更新 → 加入 items", () => {
    const wl = [appItem("VSCode")];
    const results = [
      { name: "VSCode", hasUpdate: true, latestVersion: "1.95.3" },
    ];
    const r = checkWatchlistUpdatesPure(results, wl);
    expect(r.notified).toBe(1);
    expect(r.items[0]).toMatchObject({
      type: "app",
      ref: "VSCode",
      latestVersion: "1.95.3",
    });
  });

  it("lastNotifiedVersion 匹配 → 跳过", () => {
    const wl = [appItem("VSCode", "1.95.3")];
    const results = [
      { name: "VSCode", hasUpdate: true, latestVersion: "1.95.3" },
    ];
    expect(checkWatchlistUpdatesPure(results, wl).notified).toBe(0);
  });
});

describe("checkWatchlistKeywordUpdatesPure", () => {
  const kwItem = (ref, lastMatchKey = null) => ({
    type: "keyword",
    ref,
    addedAt: 1,
    lastMatchKey,
  });

  it("首次匹配 → baseline", () => {
    const r = checkWatchlistKeywordUpdatesPure(
      [kwItem("苹果")],
      [{ title: "苹果发布新品" }],
    );
    expect(r.notified).toBe(0);
    expect(r.baselines[0].lastMatchKey).toBe("苹果发布新品");
  });

  it("新标题匹配 → 通知", () => {
    const r = checkWatchlistKeywordUpdatesPure(
      [kwItem("苹果", "旧标题")],
      [{ title: "苹果芯片突破" }],
    );
    expect(r.notified).toBe(1);
    expect(r.items[0].matchTitle).toBe("苹果芯片突破");
  });
});

describe("checkWatchlistUpdates (副作用)", () => {
  it("有通知 → saveWatchlist + sendNotification", () => {
    const saveWatchlist = vi.fn();
    const sendNotification = vi.fn();
    checkWatchlistUpdates({
      results: [{ name: "VSCode", hasUpdate: true, latestVersion: "1.0" }],
      watchlist: [appItem("VSCode")],
      saveWatchlist,
      sendNotification,
    });
    expect(saveWatchlist).toHaveBeenCalledOnce();
    expect(sendNotification).toHaveBeenCalledOnce();
  });
});

describe("checkWatchlistKeywordUpdates (副作用)", () => {
  it("新匹配 → 通知", () => {
    const sendNotification = vi.fn();
    checkWatchlistKeywordUpdates({
      watchlist: [
        { type: "keyword", ref: "AI", addedAt: 1, lastMatchKey: "旧" },
      ],
      headlines: [{ title: "AI 大模型" }],
      saveWatchlist: vi.fn(),
      sendNotification,
    });
    expect(sendNotification).toHaveBeenCalledOnce();
  });
});

