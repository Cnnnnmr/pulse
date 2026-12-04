/**
 * 按当前页面裁剪助手 FC 工具集 — 减少工具幻觉.
 */

export type AssistantPageCtx = {
  activeNav?: string;
  newsSubTab?: string;
  route?: string;
};

/** 任意页都保留的核心工具 */
export const ASSISTANT_GLOBAL_CORE_TOOLS = [
  "pulse_open",
  "navigate",
  "open_search",
  "open_settings",
  "open_digest",
  "open_reminders",
  "list_nav",
  "search",
  "query_digest",
  "create_reminder",
  "query_reminders",
  "remember_fact",
  "forget_fact",
  "list_memory",
] as const;

/**
 * 新闻阅读工具。财经与 IT 子页沿用既有交叉（两边都能摘要/打开对方文章），
 * 并带上 IT 日报与朗读。微博热搜没有文章，保持空列表。
 */
const NEWS_READ_TOOLS = [
  "summarize_ithome",
  "open_ithome_article",
  "interpret_finance",
  "open_finance_article",
  "query_ithome_digest",
  "read_ithome_aloud",
] as const;

/**
 * 助手一级页：跨模块只读。版本检查与升级确认仍只挂在 versions，不在这里放开。
 */
const ASSISTANT_HUB_TOOLS = [
  "query_apps",
  "query_github",
  "open_search_result",
  ...NEWS_READ_TOOLS,
] as const;

/** 页面专属工具（与 GLOBAL_CORE 合并） */
const PAGE_EXTRA_TOOLS: Record<string, readonly string[]> = {
  "news:finance": NEWS_READ_TOOLS,
  "news:ithome": NEWS_READ_TOOLS,
  "news:wechat-hot": [],
  news: NEWS_READ_TOOLS,
  versions: [
    "query_apps",
    "trigger_check",
    "upgrade_app",
    "bulk_upgrade_all",
    "open_search_result",
    "query_github",
  ],
  home: ["query_apps", "query_github"],
  github: ["query_github"],
  assistant: ASSISTANT_HUB_TOOLS,
};

export function resolveAssistantPageKey(ctx: AssistantPageCtx): string | null {
  const nav = ctx.activeNav?.trim();
  if (!nav) return null;
  if (nav === "news") {
    const sub = ctx.newsSubTab?.trim();
    if (sub === "ithome" || sub === "finance" || sub === "wechat-hot") {
      return `news:${sub}`;
    }
    return "news";
  }
  return nav;
}

export function resolveToolNamesForPage(ctx: AssistantPageCtx): Set<string> {
  const pageKey = resolveAssistantPageKey(ctx);
  const extras =
    (pageKey && PAGE_EXTRA_TOOLS[pageKey]) ||
    (ctx.activeNav && PAGE_EXTRA_TOOLS[ctx.activeNav]) ||
    [];
  const names = new Set<string>(ASSISTANT_GLOBAL_CORE_TOOLS);
  for (const t of extras) names.add(t);
  return names;
}

export function extractFcPageContext(
  pageData?: Record<string, unknown>,
  fallback?: AssistantPageCtx,
): AssistantPageCtx {
  const pd = pageData || {};
  return {
    activeNav:
      (typeof pd.activeNav === "string" ? pd.activeNav : undefined) ||
      fallback?.activeNav,
    route:
      (typeof pd.route === "string" ? pd.route : undefined) || fallback?.route,
    newsSubTab:
      typeof pd.newsSubTab === "string" ? pd.newsSubTab : fallback?.newsSubTab,
  };
}

export function pageToolProfileLabel(ctx: AssistantPageCtx): string {
  return resolveAssistantPageKey(ctx) || ctx.activeNav || "unknown";
}
