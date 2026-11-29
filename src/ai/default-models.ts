/**
 * src/ai/default-models.ts
 *
 * 各 cloud provider 缺省模型 — 主进程 shared-llm 与 renderer 共用，无 Node 依赖.
 *
 * Phase 5: export-only（renderer 共享，禁止 module.exports）。
 */

/**
 * P2-8: 这些是「未在 AI 设置里配置 model」时的 fallback 默认值.
 * API model id 会随 provider 升级而过时 — 用户在 AI 设置里配置/确认当前
 * model 名始终优先 (resolveSharedAiConfig 读 config.cloud.model)。
 * 2026-08 更新: Anthropic 升到 4.5 系列 (claude-3-5-* 已过时)。
 */
export const DEFAULT_MODELS = {
  openai: "gpt-4o",
  anthropic: "claude-sonnet-4-5",
  deepseek: "deepseek-chat",
  // 2026-08 z.ai 国际站目录: GLM-5 代旗舰 (1M 上下文)
  glm: "glm-5.2",
};

/** 助手简单问答路由用的轻量模型（ponytail: 与主模型相同时路由无收益） */
export const FAST_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  anthropic: "claude-haiku-4-5",
  deepseek: "deepseek-chat",
  glm: "glm-5-turbo",
};

/** P1-6: 助手输出 max_tokens 默认值 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

/**
 * P1-6: 思考型/推理型模型的推理 token 计入 max_tokens, 需更大输出预算.
 * (此前统一 8192 会让 deepseek-reasoner 在正文前就被截断)
 */
export const THINKING_MODEL_MAX_TOKENS: Record<string, number> = {
  "deepseek-reasoner": 16384,
  o1: 16384,
  "o1-mini": 16384,
  o3: 16384,
  // GLM-4.5 起全线为 hybrid-reasoning（推理内容写入 reasoning_content, 但计入输出预算）
  "glm-4.5": 16384,
  "glm-4.6": 16384,
  "glm-4.7": 16384,
  "glm-5": 16384,
  "glm-5.1": 16384,
  "glm-5.2": 16384,
};

/** 思考型模型的前缀兜底 —— 覆盖上表未逐一列出的同代变体（如 glm-4.5-air / glm-5.2-x） */
const THINKING_MODEL_PREFIXES = ["glm-4.5", "glm-4.6", "glm-4.7", "glm-5"];

/** P1-6: 按模型名解析输出 max_tokens (思考型加大, 否则默认) */
export function resolveMaxOutputTokens(
  model?: string,
  fallback: number = DEFAULT_MAX_OUTPUT_TOKENS,
): number {
  if (!model) return fallback;
  const exact = THINKING_MODEL_MAX_TOKENS[model];
  if (typeof exact === "number") return exact;
  if (THINKING_MODEL_PREFIXES.some((p) => model.startsWith(p))) {
    return THINKING_MODEL_MAX_TOKENS["glm-5"];
  }
  return fallback;
}
