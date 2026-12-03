import { describe, expect, it } from "vitest";
import { buildOpenAiFcRequest, buildAnthropicFcRequest, resolveFcToolPolicy } from "../../src/ai/fc-tool-policy";
import { wantsUiTool } from "../../src/shared/pulse-infer-registry";

describe("fc-tool-policy", () => {
  it.each([undefined, "home", "movies", "invest", "unknown"])("exposes memory tools in both providers on page %s", (activeNav) => {
    const ctx = { userText: "记住我喜欢简洁回答" };
    const opts = { model: "test", pageCtx: activeNav ? { activeNav } : undefined };
    const openAi = buildOpenAiFcRequest([], ctx, opts).tools.map((tool) => tool.function.name);
    const anthropic = (buildAnthropicFcRequest([], ctx, opts).body.tools as Array<{ name: string }>).map((tool) => tool.name);
    for (const names of [openAi, anthropic]) {
      expect(names).toEqual(expect.arrayContaining(["remember_fact", "forget_fact", "list_memory"]));
    }
  });

  it("wantsUiTool aligns with resolveFcToolPolicy", () => {
    const ctx = { userText: "打开应用列表页面" };
    expect(wantsUiTool(ctx)).toBe(true);
    expect(resolveFcToolPolicy(ctx).forceUiTool).toBe(true);
    expect(resolveFcToolPolicy(ctx).openAiToolChoice).toBe("required");
    expect(resolveFcToolPolicy(ctx).anthropicToolChoice).toEqual({ type: "any" });
  });

  it("does not force tools for pure data queries", () => {
    const ctx = { userText: "有哪些应用需要更新？" };
    expect(wantsUiTool(ctx)).toBe(false);
    expect(resolveFcToolPolicy(ctx).forceUiTool).toBe(false);
    expect(resolveFcToolPolicy(ctx).openAiToolChoice).toBe("auto");
  });

  it("forces UI tools on affirmation after offer", () => {
    const ctx = {
      userText: "需要",
      priorAssistantText: "要不要打开 GitHub 页面看看？",
    };
    expect(resolveFcToolPolicy(ctx).forceUiTool).toBe(true);
  });
});

it("codex-accounts UI intent still sends usable core tools", () => {
  const ctx = { userText: "打开 Codex 账号页" };
  const policy = resolveFcToolPolicy(ctx, { activeNav: "codex-accounts" });
  const req = buildOpenAiFcRequest([{ role: "user", content: "打开账号页" }], ctx, {
    model: "test",
    pageCtx: { activeNav: "codex-accounts" },
  });
  expect(req.tools.length).toBeGreaterThan(0);
  expect(req.tools.map((t) => t.function.name)).toContain("pulse_open");
});
