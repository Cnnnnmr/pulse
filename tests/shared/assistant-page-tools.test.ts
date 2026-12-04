import { describe, expect, it } from "vitest";
import {
  extractFcPageContext,
  resolveAssistantPageKey,
  resolveToolNamesForPage,
  type AssistantPageCtx,
} from "../../src/shared/assistant-page-tools";
import {
  resolveFcToolPolicy,
  buildOpenAiFcRequest,
  buildAnthropicFcRequest,
} from "../../src/ai/fc-tool-policy";
import { wantsUiTool } from "../../src/shared/pulse-infer-registry";

const ITHOME_DIGEST_QUERY = "今天科技圈有什么重点";

/** 非 UI 意图下，两个 provider 实际发给模型的工具名。 */
function fcToolNames(pageCtx: AssistantPageCtx, userText = ITHOME_DIGEST_QUERY) {
  expect(wantsUiTool({ userText })).toBe(false);
  const uiCtx = { userText };
  const opts = { model: "test", pageCtx };
  const openAi = buildOpenAiFcRequest(
    [{ role: "user", content: userText }],
    uiCtx,
    opts,
  ).tools.map((tool) => tool.function.name);
  const anthropic = (
    buildAnthropicFcRequest([{ role: "user", content: userText }], uiCtx, opts)
      .body.tools as Array<{ name: string }>
  ).map((tool) => tool.name);
  return [openAi, anthropic];
}

describe("assistant-page-tools", () => {
  it("resolveAssistantPageKey handles news sub tabs", () => {
    expect(
      resolveAssistantPageKey({ activeNav: "news", newsSubTab: "finance" }),
    ).toBe("news:finance");
    expect(resolveAssistantPageKey({ activeNav: "movies" })).toBe("movies");
    // v3.4: invest 页面 key 已随投资模块移除
    expect(resolveAssistantPageKey({ activeNav: "invest" })).toBe("invest");
  });

  it("resolveToolNamesForPage includes page-specific tools", () => {
    // v3.5: movies/concerts 页面 key 已移除 → 落到 nav 本身, 无额外工具
    const movies = resolveToolNamesForPage({ activeNav: "movies" });
    expect(movies.has("query_movies")).toBe(false);
    expect(movies.has("open_movie_detail")).toBe(false);

    const versions = resolveToolNamesForPage({ activeNav: "versions" });
    expect(versions.has("query_apps")).toBe(true);
    expect(versions.has("query_movies")).toBe(false);
  });

  it("extractFcPageContext reads pageData snapshot", () => {
    expect(
      extractFcPageContext(
        { activeNav: "news", newsSubTab: "ithome", route: "news" },
        { activeNav: "home" },
      ),
    ).toEqual({
      activeNav: "news",
      route: "news",
      newsSubTab: "ithome",
    });
  });
});

describe("fc-tool-policy page filtering", () => {
  it("limits tools on unknown page for normal queries", () => {
    const policy = resolveFcToolPolicy(
      { userText: "最近有什么热映" },
      { activeNav: "home" },
    );
    expect(policy.forceUiTool).toBe(false);
    expect(policy.allowedToolCount).toBeLessThan(30);
    const req = buildOpenAiFcRequest(
      [{ role: "user", content: "最近有什么热映" }],
      { userText: "最近有什么热映" },
      { model: "test", pageCtx: { activeNav: "home" } },
    );
    const names = req.tools.map((t) => t.function.name);
    expect(names).toContain("query_github");
    expect(names).not.toContain("query_movies");
  });

  it("wantsUiTool still forces UI subset on movies page", () => {
    const policy = resolveFcToolPolicy(
      { userText: "打开应用列表" },
      { activeNav: "movies" },
    );
    expect(policy.forceUiTool).toBe(true);
    expect(policy.openAiToolChoice).toBe("required");
    const req = buildOpenAiFcRequest(
      [{ role: "user", content: "打开应用列表" }],
      { userText: "打开应用列表" },
      { model: "test", pageCtx: { activeNav: "movies" } },
    );
    const names = req.tools.map((t) => t.function.name);
    expect(names).toContain("pulse_open");
    expect(names).toContain("navigate");
    expect(names).not.toContain("query_movies");
  });
});

describe("IT news tools reach the model", () => {
  it.each([
    ["news:ithome", { activeNav: "news", newsSubTab: "ithome" }],
    ["news", { activeNav: "news" }],
    ["news:finance", { activeNav: "news", newsSubTab: "finance" }],
  ] as const)("offers digest and read-aloud on %s", (_label, pageCtx) => {
    for (const names of fcToolNames(pageCtx)) {
      expect(names).toContain("query_ithome_digest");
      expect(names).toContain("read_ithome_aloud");
      expect(names).toContain("summarize_ithome");
    }
  });

  it("does not offer IT digest tools outside news article pages", () => {
    for (const pageCtx of [
      { activeNav: "news", newsSubTab: "wechat-hot" },
      { activeNav: "github" },
      { activeNav: "versions" },
      { activeNav: "home" },
    ]) {
      for (const names of fcToolNames(pageCtx)) {
        expect(names).not.toContain("query_ithome_digest");
        expect(names).not.toContain("read_ithome_aloud");
      }
    }
  });
});

describe("assistant page hub profile", () => {
  const UPGRADE_CONFIRM_TOOLS = [
    "upgrade_app",
    "bulk_upgrade_all",
    "trigger_check",
  ] as const;

  it("offers read tools across modules and keeps upgrade confirms on versions", () => {
    const assistant = resolveToolNamesForPage({ activeNav: "assistant" });
    const versions = resolveToolNamesForPage({ activeNav: "versions" });

    for (const name of [
      "pulse_open",
      "query_digest",
      "remember_fact",
      "query_apps",
      "query_github",
      "open_search_result",
      "query_ithome_digest",
      "summarize_ithome",
      "interpret_finance",
      "read_ithome_aloud",
      "open_ithome_article",
      "open_finance_article",
    ]) {
      expect(assistant.has(name)).toBe(true);
    }

    for (const name of UPGRADE_CONFIRM_TOOLS) {
      expect(assistant.has(name)).toBe(false);
      expect(versions.has(name)).toBe(true);
    }

    for (const names of fcToolNames(
      { activeNav: "assistant" },
      "有哪些应用需要更新？今天科技圈有什么重点",
    )) {
      expect(names).toContain("query_apps");
      expect(names).toContain("query_github");
      expect(names).toContain("query_ithome_digest");
      expect(names).toContain("summarize_ithome");
      expect(names).toContain("read_ithome_aloud");
      expect(names).not.toContain("upgrade_app");
      expect(names).not.toContain("bulk_upgrade_all");
      expect(names).not.toContain("trigger_check");
    }
  });
});
