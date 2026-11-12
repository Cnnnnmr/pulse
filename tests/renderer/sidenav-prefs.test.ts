// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadPrefs,
  savePrefs,
  hideItem,
  restoreItem,
  listVisible,
  listHidden,
  resetPrefs,
  reorderItems,
  STORAGE_KEY_FOR_TESTS,
  DEFAULTS_FOR_TESTS,
} from "../../src/renderer/components/sidenav-prefs.ts";
import { NAV_KEYS_LIST } from "../../src/renderer/nav/navStore.ts";

describe("sidenav-prefs", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("loadPrefs: 默认值 (无 localStorage)", () => {
    const p = loadPrefs();
    expect(p.version).toBe(2);
    expect(p.order).toEqual(NAV_KEYS_LIST);
    expect(p.hidden).toEqual([]);
    expect(p.favorites).toEqual([]);
  });

  it("savePrefs → loadPrefs 还原 (round-trip)", () => {
    const original = {
      version: 2,
      order: ["news", "movies", "versions"],
      hidden: ["movies"],
      favorites: ["news"],
    };
    savePrefs(original);
    const got = loadPrefs();
    expect(got).toEqual(original);
  });

  it("loadPrefs: localStorage 损坏 (JSON parse fail) → 返 DEFAULTS", () => {
    localStorage.setItem(STORAGE_KEY_FOR_TESTS, "not json {{{");
    const p = loadPrefs();
    expect(p.order).toEqual(NAV_KEYS_LIST);
    expect(p.hidden).toEqual([]);
    expect(p.favorites).toEqual([]);
  });

  it("loadPrefs: version 不匹配 → 返 DEFAULTS", () => {
    localStorage.setItem(
      STORAGE_KEY_FOR_TESTS,
      JSON.stringify({ version: 99, order: [], hidden: [], favorites: [] }),
    );
    const p = loadPrefs();
    expect(p.order).toEqual(NAV_KEYS_LIST);
  });

  it("loadPrefs: 过滤未知 key (防御)", () => {
    localStorage.setItem(
      STORAGE_KEY_FOR_TESTS,
      JSON.stringify({
        version: 2,
        order: ["invest", "evil-key", "versions"], // invest = v3.4 已移除的 key
        hidden: ["another-evil"],
        favorites: ["goofish", "evil-fav"],
      }),
    );
    const p = loadPrefs();
    expect(p.order).toEqual(["versions"]);
    expect(p.hidden).toEqual([]);
    expect(p.favorites).toEqual([]);
  });

  it("hideItem: 加 key 到 hidden", () => {
    const p0 = resetPrefs();
    const p1 = hideItem(p0, "news");
    expect(p1.hidden).toEqual(["news"]);
    expect(p0.hidden).toEqual([]); // 不修改原 prefs
  });

  it("hideItem: 幂等 (重复加不重复)", () => {
    const p = hideItem(hideItem(resetPrefs(), "news"), "news");
    expect(p.hidden).toEqual(["news"]);
  });

  it("hideItem: 未知 key 忽略", () => {
    const p = hideItem(resetPrefs(), "evil-key");
    expect(p.hidden).toEqual([]);
  });

  it("restoreItem: 从 hidden 移除", () => {
    const p0 = hideItem(resetPrefs(), "news");
    const p1 = restoreItem(p0, "news");
    expect(p1.hidden).toEqual([]);
    expect(p0.hidden).toEqual(["news"]); // 不修改原 prefs
  });

  it("restoreItem: key 不在 hidden → noop", () => {
    const p0 = hideItem(resetPrefs(), "news");
    const p1 = restoreItem(p0, "versions");
    expect(p1.hidden).toEqual(["news"]);
  });

  it("listVisible: 按 order 排, 排除 hidden", () => {
    const p = {
      version: 2,
      order: ["news", "versions", "movies"],
      hidden: ["movies"],
      favorites: [],
    };
    // 注: listVisible 不做 legacy alias/filter, 直接用 prefs.order/hidden.
    // order filter hidden → ["news", "versions"]
    // 兜底: NAV_KEYS 中漏掉 + 非 hidden → 加 ai-leaderboard/github/concerts/ai-usage
    // (movies 在 hidden, 不加)
    expect(new Set(listVisible(p))).toEqual(
      new Set(["news", "versions", "ai-leaderboard", "github", "concerts", "ai-usage"]),
    );
  });

  it("listVisible: prefs 为 null → 返 NAV_KEYS_LIST", () => {
    expect(listVisible(null)).toEqual(NAV_KEYS_LIST);
  });

  // ponytail: bug 回归 — 老版本升级后 prefs.order 短于 NAV_KEYS_LIST (如 v2.79 → v2.80+ 加 github),
  // listVisible 必须把漏掉的 known key 兜底视为可见, 跟 effectiveVisibleItems (navStore.js) 口径一致.
  // 修前 listVisible 返 5 项, listHidden 误报 "已隐藏 (2)" 与侧边栏显示矛盾.
  it("listVisible: prefs.order 短于 NAV_KEYS_LIST → 兜底追加漏掉的 known key (regression: 升级后已隐藏误报)", () => {
    const p = {
      version: 2,
      order: ["news", "ai-usage", "versions"], // 老版本 order, 缺 ai-leaderboard/github
      hidden: [],
      favorites: [],
    };
    const visible = listVisible(p);
    expect(visible).toHaveLength(NAV_KEYS_LIST.length);
    expect(new Set(visible)).toEqual(new Set(NAV_KEYS_LIST));
    // 兜底项必须在末尾 (registry 顺序: ai-leaderboard, github, movies, concerts)
    expect(visible).toEqual([
      "news",
      "ai-usage",
      "versions",
      "ai-leaderboard",
      "github",
      "movies",
      "concerts",
    ]);
  });

  it("listHidden: NAV_KEYS 中 prefs.hidden 标记的项 (按 NAV_KEYS 默认顺序)", () => {
    const p = {
      version: 2,
      order: NAV_KEYS_LIST,
      hidden: ["news", "versions"],
      favorites: [],
    };
    // 顺序按 NAV_KEYS_LIST 排 (news 在 versions 前)
    expect(new Set(listHidden(p))).toEqual(new Set(["news", "versions"]));
    expect(listHidden(p)).toEqual(["news", "versions"]);
  });

  // ponytail: bug 回归 — 升级后 prefs.order 短, 但 prefs.hidden = [] → listHidden 必须返 [],
  // 不能误报 "已隐藏".
  it("listHidden: prefs.order 短但 prefs.hidden 空 → 返 [] (regression: 已隐藏误报)", () => {
    const p = {
      version: 2,
      order: ["news", "ai-usage", "versions"],
      hidden: [],
      favorites: [],
    };
    expect(listHidden(p)).toEqual([]);
  });

  it("savePrefs: JSON.stringify 抛错 → console.warn + 返 false, 不抛", () => {
    // happy-dom 的 localStorage.setItem 不抛 quota — 测试 savePrefs 内部错误兜底
    let warned = false;
    const origWarn = console.warn;
    console.warn = () => {
      warned = true;
    };
    const origJSON = JSON.stringify;
    JSON.stringify = () => {
      throw new Error("circular reference");
    };
    let ok;
    try {
      ok = savePrefs(resetPrefs());
    } finally {
      JSON.stringify = origJSON;
      console.warn = origWarn;
    }
    expect(ok).toBe(false);
    expect(warned).toBe(true);
  });

  // P-N+ v3 (2026-07-10): 'ithome' / 'wechat-hot' 归一到 'news'.
  // v3.4: invest/goofish/vault key 已移除 — 旧落盘里的这些 key 被 NAV_KEYS
  // 白名单校验静默丢弃 (无 alias).
  it("v3 迁移: loadPrefs alias 'ithome'/'wechat-hot' → 'news'; 移除的 key 被丢弃", () => {
    localStorage.setItem(
      STORAGE_KEY_FOR_TESTS,
      JSON.stringify({
        version: 2,
        order: ["ithome", "wechat-hot", "invest", "news"],
        hidden: ["ithome"],
        favorites: ["wechat-hot"],
      }),
    );
    const p = loadPrefs();
    expect(p.order).toEqual(["news"]);
    expect(p.hidden).toEqual(["news"]); // dedupe 后
    expect(p.favorites).toEqual(["news"]);
  });

  it("v3 迁移: savePrefs alias 旧 key → 'news' 写盘", () => {
    savePrefs({
      version: 2,
      order: ["ithome"],
      hidden: [],
      favorites: ["wechat-hot"],
    });
    const raw = localStorage.getItem(STORAGE_KEY_FOR_TESTS);
    const parsed = JSON.parse(raw);
    expect(parsed.order).toEqual(["news"]);
    expect(parsed.favorites).toEqual(["news"]);
  });
});

describe("sidenav-prefs: reorderItems", () => {
  beforeEach(() => localStorage.clear());

  it("reorderItems: from → to 'before'", () => {
    // v3.4 默认顺序按 section 分组 [news, ai-leaderboard, github, movies, concerts, ai-usage, versions].
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "news", "movies", "before");
    expect(p1.order).toEqual([
      "ai-leaderboard",
      "github",
      "news",
      "movies",
      "concerts",
      "ai-usage",
      "versions",
    ]);
  });

  it("reorderItems: from → to 'after'", () => {
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "news", "movies", "after");
    expect(p1.order).toEqual([
      "ai-leaderboard",
      "github",
      "movies",
      "news",
      "concerts",
      "ai-usage",
      "versions",
    ]);
  });

  it("reorderItems: from === to → noop (同一 ref)", () => {
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "news", "news", "before");
    expect(p1).toBe(p0);
  });

  it("reorderItems: from 在 to 之后 → 'after' 正确", () => {
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "versions", "news", "after");
    expect(p1.order[1]).toBe("versions"); // versions 应当到 news 之后
  });

  it("reorderItems: from 未知 key → 返新 prefs 但 order 不变", () => {
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "evil", "news", "before");
    expect(p1.order).toEqual(p0.order);
  });

  it("reorderItems: to 未知 key → 返新 prefs 但 order 不变", () => {
    const p0 = resetPrefs();
    const p1 = reorderItems(p0, "news", "evil", "before");
    expect(p1.order).toEqual(p0.order);
  });

  it("reorderItems: 不修改原 prefs", () => {
    const p0 = resetPrefs();
    const before = p0.order.slice();
    reorderItems(p0, "news", "movies", "before");
    expect(p0.order).toEqual(before);
  });

  it("DEFAULTS_FOR_TESTS: 7 个 nav key (v3.4 移除 invest/goofish/vault)", () => {
    expect(DEFAULTS_FOR_TESTS.order).toHaveLength(7);
    expect(DEFAULTS_FOR_TESTS.hidden).toEqual([]);
  });
});
