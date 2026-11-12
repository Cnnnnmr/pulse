// @vitest-environment happy-dom
/**
 * tests/renderer/nav-refresh.test.js
 *
 * v2.24.2 — 单测全局刷新 registry:
 *   - REFRESHABLE_NAV_KEYS 只含 news (合并 IT 新闻 + 微博热搜)
 *   - 不包含 ai-usage / versions (后续按需扩展)
 *   - news 看 DOM sub-tab 派发到对应 fn
 *   - refreshActiveNav 派发到对应 fn
 *   - 未注册的 nav key 返 false 不抛错
 *
 * 2026-07-10 P-N+: IT 新闻 + 微博热搜 合并 → 'news'.
 * 2026-08 (v2.80): worldcup 模块整体下线, 删对应 dispatch.
 * v3.4: invest (funds/metals) 刷新分支已随投资模块移除.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock 所有依赖模块, 因为 vitest ESM 需要先 hoist vi.mock 才能生效
vi.mock("../../src/renderer/wechat-hot/store.ts", () => ({
  refreshWechatHot: vi.fn(),
}));
vi.mock("../../src/renderer/ithome/store.ts", () => ({
  refreshIthomeNews: vi.fn(),
}));

import {
  refreshActiveNav,
  getRefreshEntry,
  REFRESHABLE_NAV_KEYS,
} from "../../src/renderer/nav-refresh.ts";
import { refreshWechatHot } from "../../src/renderer/wechat-hot/store.ts";
import { refreshIthomeNews } from "../../src/renderer/ithome/store.ts";

beforeEach(() => {
  vi.clearAllMocks();
  refreshWechatHot.mockResolvedValue(true);
  refreshIthomeNews.mockResolvedValue(undefined);
  // 清掉 news-layout DOM 状态 (上一 test 可能设过 sub-tab)
  document.querySelector(".news-layout")?.removeAttribute("data-subtab");
});

describe("nav-refresh REFRESHABLE_NAV_KEYS", () => {
  it("contains news only (v3.4 删 invest)", () => {
    expect(REFRESHABLE_NAV_KEYS.has("news")).toBe(true);
    expect(REFRESHABLE_NAV_KEYS.has("invest")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("worldcup")).toBe(false);
  });

  it("does NOT contain legacy funds/metals/stocks/ithome/wechat-hot/ai-usage/versions", () => {
    expect(REFRESHABLE_NAV_KEYS.has("funds")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("metals")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("stocks")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("ithome")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("wechat-hot")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("ai-usage")).toBe(false);
    expect(REFRESHABLE_NAV_KEYS.has("versions")).toBe(false);
  });
});

describe("getRefreshEntry", () => {
  it("returns entry for news (P-N+ 合并)", () => {
    const e = getRefreshEntry("news");
    expect(e).toBeTruthy();
    expect(e.label).toContain("新闻");
    expect(typeof e.fn).toBe("function");
  });

  it("returns null for unknown nav key", () => {
    expect(getRefreshEntry("nope")).toBeNull();
    expect(getRefreshEntry("ai-usage")).toBeNull();
    expect(getRefreshEntry("worldcup")).toBeNull();
  });
});

describe("refreshActiveNav dispatch", () => {
  it("news 默认 (无 DOM data-subtab) → refreshIthomeNews", async () => {
    const ok = await refreshActiveNav("news");
    expect(ok).toBe(true);
    expect(refreshIthomeNews).toHaveBeenCalledTimes(1);
    expect(refreshWechatHot).not.toHaveBeenCalled();
  });

  it("news + DOM data-subtab=wechat-hot → refreshWechatHot", async () => {
    const el = document.createElement("div");
    el.className = "news-layout";
    el.setAttribute("data-subtab", "wechat-hot");
    document.body.appendChild(el);
    try {
      const ok = await refreshActiveNav("news");
      expect(ok).toBe(true);
      expect(refreshWechatHot).toHaveBeenCalledTimes(1);
      expect(refreshIthomeNews).not.toHaveBeenCalled();
    } finally {
      el.remove();
    }
  });

  it("news + DOM data-subtab=ithome → refreshIthomeNews", async () => {
    const el = document.createElement("div");
    el.className = "news-layout";
    el.setAttribute("data-subtab", "ithome");
    document.body.appendChild(el);
    try {
      const ok = await refreshActiveNav("news");
      expect(ok).toBe(true);
      expect(refreshIthomeNews).toHaveBeenCalledTimes(1);
      expect(refreshWechatHot).not.toHaveBeenCalled();
    } finally {
      el.remove();
    }
  });

  it("worldcup → returns false (v2.80 已下线, no entry)", async () => {
    const ok = await refreshActiveNav("worldcup");
    expect(ok).toBe(false);
  });

  it("invest → returns false (v3.4 已移除, no entry)", async () => {
    const ok = await refreshActiveNav("invest");
    expect(ok).toBe(false);
  });

  it("returns false (does not throw) for unknown nav key", async () => {
    const ok = await refreshActiveNav("unknown");
    expect(ok).toBe(false);
    expect(refreshWechatHot).not.toHaveBeenCalled();
    expect(refreshIthomeNews).not.toHaveBeenCalled();
  });

  it("swallows thrown errors from refresh fn (UI surfaces errors via tab signals)", async () => {
    refreshIthomeNews.mockRejectedValueOnce(new Error("upstream down"));
    const ok = await refreshActiveNav("news");
    expect(ok).toBe(true); // dispatched, error swallowed
    expect(refreshIthomeNews).toHaveBeenCalledTimes(1);
  });
});
