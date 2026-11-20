import { describe, expect, it } from "vitest";
import {
  inferPulseHref,
  inferUiActionFromContext,
  isDigestOpenIntent,
  isDigestQueryIntent,
  navHrefFromText,
  PULSE_INFER_RULE_IDS,
} from "../../src/shared/pulse-infer-registry";
import {
  augmentRendererActions,
  inferNavigateFromAffirmation,
  inferNavigateFromAssistantClaim,
  inferNavigateFromUserText,
  normalizeNavKey,
} from "../../src/ai/assistant-nav-infer";

describe("pulse-infer-registry", () => {
  it("registers rules in priority order", () => {
    expect(PULSE_INFER_RULE_IDS[0]).toBe("overlay-digest");
    expect(PULSE_INFER_RULE_IDS).not.toContain("movie-detail"); // v3.5 已删
    expect(PULSE_INFER_RULE_IDS).toContain("nav-user-open");
  });

  it("inferPulseHref opens digest for 早报 query on movies page", () => {
    expect(
      inferPulseHref({
        userText: "今天早报有什么?",
        assistantText: "已经为你打开今日早报",
        activeNav: "movies",
      }),
    ).toBeNull();
  });

  it("isDigestQueryIntent vs isDigestOpenIntent", () => {
    expect(isDigestQueryIntent("今天早报有什么?")).toBe(true);
    expect(isDigestQueryIntent("今天日报有什么?")).toBe(true);
    expect(isDigestOpenIntent("今天早报有什么?")).toBe(false);
    expect(isDigestOpenIntent("打开今日早报")).toBe(true);
    expect(isDigestOpenIntent("打开今日日报")).toBe(true);
    expect(isDigestQueryIntent("今天有什么要点?")).toBe(true);
    expect(isDigestOpenIntent("打开今日要点")).toBe(true);
    expect(navHrefFromText("今天早报有什么")).toBeNull();
    expect(navHrefFromText("今天日报有什么")).toBeNull();
    expect(navHrefFromText("打开今日早报")).toBe("pulse://overlay/digest");
    expect(navHrefFromText("打开今日日报")).toBe("pulse://overlay/digest");
    expect(navHrefFromText("打开今日要点")).toBe("pulse://overlay/digest");
  });

  it("v3.5: movie-detail 规则已删 → 不再产出 movies href", () => {
    expect(inferPulseHref({ userText: "八仙!", activeNav: "movies" })).toBeNull();
  });

  it("navHrefFromText maps aliases to pulse nav href", () => {
    expect(navHrefFromText("打开电影页面")).toBeNull(); // v3.5 movies 已删
    expect(navHrefFromText("打开应用列表")).toBe("pulse://nav/versions");
  });

  it("inferUiActionFromContext returns parsed action", () => {
    expect(
      inferUiActionFromContext({
        userText: "打开应用列表页面",
      }),
    ).toEqual({
      tool: "navigate",
      params: { nav: "versions" },
    });
  });
});

describe("assistant-nav-infer", () => {
  it("normalizeNavKey maps Chinese aliases to nav keys", () => {
    expect(normalizeNavKey("versions")).toBe("versions");
    expect(normalizeNavKey("应用列表")).toBe("versions");
    expect(normalizeNavKey("版本检查")).toBe("versions");
    expect(normalizeNavKey("GitHub 收录")).toBe("github");
    // v3.4: funds/invest 已移除 → 不再映射
    expect(normalizeNavKey("funds")).toBe("");
    expect(normalizeNavKey("基金")).toBe("");
  });

  it("inferNavigateFromUserText detects open-page intents", () => {
    expect(inferNavigateFromUserText("打开应用列表页面")).toEqual({
      tool: "navigate",
      params: { nav: "versions" },
    });
    expect(inferNavigateFromUserText("跳转到 GitHub")).toEqual({
      tool: "navigate",
      params: { nav: "github" },
    });
  });

  it("inferNavigateFromUserText ignores pure query intents", () => {
    expect(inferNavigateFromUserText("有哪些应用需要更新？")).toBeNull();
  });

  it("inferNavigateFromAffirmation handles short yes after offer", () => {
    expect(
      inferNavigateFromAffirmation("需要", "要不要打开 GitHub 页面看看？"),
    ).toEqual({
      tool: "navigate",
      params: { nav: "github" },
    });
    expect(inferNavigateFromAffirmation("好的", "今天天气不错")).toBeNull();
  });

  it("inferNavigateFromAssistantClaim handles claimed navigation without tool", () => {
    expect(inferNavigateFromAssistantClaim("已经为你打开 GitHub 页面")).toEqual({
      tool: "navigate",
      params: { nav: "github" },
    });
  });

  it("augmentRendererActions infers from affirmation context", () => {
    const actions = augmentRendererActions("需要", [], {
      priorAssistantText: "需要我帮你打开 GitHub 页面吗？",
    });
    expect(actions).toEqual([{ tool: "navigate", params: { nav: "github" } }]);
  });

  it("augmentRendererActions infers from assistant claim text", () => {
    const actions = augmentRendererActions("需要", [], {
      assistantText: "已经为你打开 GitHub 页面",
    });
    expect(actions).toEqual([{ tool: "navigate", params: { nav: "github" } }]);
  });

  it("augmentRendererActions normalizes bad nav params and infers when missing", () => {
    const normalized = augmentRendererActions("打开版本检查", [
      { tool: "navigate", params: { nav: "版本检查" } },
    ]);
    expect(normalized[0]).toEqual({
      tool: "navigate",
      params: { nav: "versions" },
    });

    const inferred = augmentRendererActions("打开应用列表页面", []);
    expect(inferred).toEqual([
      { tool: "navigate", params: { nav: "versions" } },
    ]);
  });

  it("augmentRendererActions does not duplicate when navigate already present", () => {
    const actions = augmentRendererActions("打开应用列表", [
      { tool: "navigate", params: { nav: "versions" } },
    ]);
    expect(actions).toHaveLength(1);
  });
});
