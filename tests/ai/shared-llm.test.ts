/**
 * tests/ai/shared-llm.test.js
 */

import { describe, it, expect } from "vitest";
import {
  SUPPORTED_PROVIDERS,
  chatCompletion,
  extractUsageTotalTokens,
} from "../../src/ai/shared-llm.ts";
import {
  DEFAULT_MODELS,
  resolveMaxOutputTokens,
  DEFAULT_MAX_OUTPUT_TOKENS,
} from "../../src/ai/default-models.ts";

describe("shared-llm", () => {
  it("导出支持的 provider 列表 (v3.7: minimax 下线, 只留 deepseek/glm)", () => {
    expect(SUPPORTED_PROVIDERS).toContain("deepseek");
    expect(SUPPORTED_PROVIDERS).toContain("glm");
    expect(SUPPORTED_PROVIDERS).not.toContain("minimax");
  });

  it("缺省模型表含 deepseek / glm", () => {
    expect(DEFAULT_MODELS.deepseek).toBe("deepseek-chat");
    expect(DEFAULT_MODELS.glm).toBe("glm-5.2");
  });

  it("空 messages 返回 empty_messages", async () => {
    const r = await chatCompletion([]);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("empty_messages");
  });

  it("extractUsageTotalTokens 归一 openai/anthropic usage", () => {
    expect(extractUsageTotalTokens({ usage: { total_tokens: 42 } }, "openai")).toBe(42);
    expect(
      extractUsageTotalTokens(
        { usage: { input_tokens: 10, output_tokens: 32 } },
        "anthropic",
      ),
    ).toBe(42);
    expect(extractUsageTotalTokens({ usage: { total_tokens: 0 } }, "openai")).toBeNull();
    expect(extractUsageTotalTokens({}, "openai")).toBeNull();
    expect(extractUsageTotalTokens(null, "openai")).toBeNull();
  });

  it("resolveMaxOutputTokens 思考型加大, 其余默认", () => {
    expect(resolveMaxOutputTokens("deepseek-reasoner")).toBe(16384);
    expect(resolveMaxOutputTokens("glm-5.2")).toBe(16384);
    expect(resolveMaxOutputTokens("gpt-4o")).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveMaxOutputTokens()).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveMaxOutputTokens(undefined, 4096)).toBe(4096);
  });

  it("clampLlmTimeoutMs: 默认/下限/上限/自定义", async () => {
    const { clampLlmTimeoutMs, LLM_TIMEOUT_DEFAULT_MS, LLM_TIMEOUT_MIN_MS, LLM_TIMEOUT_MAX_MS } =
      await import("../../src/ai/shared-llm");
    expect(clampLlmTimeoutMs(undefined)).toBe(LLM_TIMEOUT_DEFAULT_MS);
    expect(clampLlmTimeoutMs(0)).toBe(LLM_TIMEOUT_DEFAULT_MS);
    expect(clampLlmTimeoutMs(-5)).toBe(LLM_TIMEOUT_DEFAULT_MS);
    expect(clampLlmTimeoutMs(500)).toBe(LLM_TIMEOUT_MIN_MS); // 低于下限 → 10s
    expect(clampLlmTimeoutMs(999_999)).toBe(LLM_TIMEOUT_MAX_MS); // 高于上限 → 300s
    expect(clampLlmTimeoutMs(60_000)).toBe(60_000);
  });
});
