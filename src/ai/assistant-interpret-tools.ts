/**
 * AI 解读类助手工具 — 复用 finance / ithome 现有 LLM 管线.
 * (v3.4: advise_stocks 已随投资模块移除)
 * (v3.5: query_movies/query_concerts 已随电影/演出模块移除)
 */
import type { ToolResult } from "./assistant-tools";
import {
  interpretCacheKey,
  withInterpretCache,
} from "./assistant-interpret-cache";

const REASON_LABELS: Record<string, string> = {
  article_not_found: "未找到对应文章，请提供 id 或更准确的标题关键词",
  config_missing: "请先在设置中配置 AI Provider 和 API Key",
  api_key_missing: "请先在设置中配置 API Key",
  budget_exceeded: "今日 Token 预算已用尽",
  llm_failed: "AI 请求失败，请稍后再试",
  parse_failed: "AI 返回格式异常，请重试",
};

function fail(tool: string, reason: string, extra?: string): ToolResult {
  const hint = REASON_LABELS[reason] || reason;
  return {
    tool,
    ok: false,
    summary: extra ? `${hint}\n${extra}` : hint,
  };
}

function resolveFinanceArticleId(
  params: Record<string, unknown>,
  pageData?: Record<string, unknown>,
): string | null {
  if (typeof params.id === "string" && params.id.trim()) {
    return params.id.trim();
  }
  const ctx = pageData?.financeArticle as { id?: string } | undefined;
  if (ctx?.id) return ctx.id;
  const title =
    (typeof params.title === "string" && params.title.trim()) ||
    (typeof params.q === "string" && params.q.trim()) ||
    "";
  if (!title) return null;
  const newsStore: any = require("../main/finance/news-store.js");
  const hits = newsStore.getFiltered(undefined, {
    category: "all",
    search: title,
    sort: "time",
  });
  return hits[0]?.id || null;
}

function resolveIthomeArticleId(
  params: Record<string, unknown>,
  pageData?: Record<string, unknown>,
): string | null {
  if (typeof params.id === "string" && params.id.trim()) {
    return params.id.trim();
  }
  const ctx = pageData?.ithomeArticle as { id?: string } | undefined;
  if (ctx?.id) return ctx.id;
  const title =
    (typeof params.title === "string" && params.title.trim()) ||
    (typeof params.q === "string" && params.q.trim()) ||
    "";
  if (!title) return null;
  const newsStore: any = require("../main/ithome/news-store");
  const all = newsStore.loadAll();
  const articles = Object.values(all?.articles || {}) as Array<{ id?: string; title?: string }>;
  const q = title.toLowerCase();
  const hit = articles.find(
    (a) => a?.title && String(a.title).toLowerCase().includes(q),
  );
  return hit?.id || null;
}

export async function runInterpretFinance(
  params: Record<string, unknown>,
  pageData?: Record<string, unknown>,
): Promise<ToolResult> {
  const id = resolveFinanceArticleId(params, pageData);
  if (!id) {
    return fail(
      "interpret_finance",
      "article_not_found",
      "可在财经新闻页选中文章后说「解读这篇」，或提供 title 关键词。",
    );
  }
  const cacheKey = interpretCacheKey("interpret_finance", { id });
  return withInterpretCache(cacheKey, async () => {
  const { fetchFinanceInterpret } = require("./finance-news-interpret");
  const res = await fetchFinanceInterpret({
    id,
    force: params.force === true,
  });
  if (!res?.ok) {
    return fail("interpret_finance", res?.reason || "llm_failed", res?.error);
  }
  const lines = [res.summary || ""];
  if (Array.isArray(res.highlights) && res.highlights.length > 0) {
    lines.push(`要点：${res.highlights.join("；")}`);
  }
  if (res.sentiment?.label) {
    lines.push(`情绪：${res.sentiment.label}`);
  }
  if (res.cached) lines.push("（持久缓存）");
  return {
    tool: "interpret_finance",
    ok: true,
    summary: lines.filter(Boolean).join("\n"),
    items: [
      {
        label: "打开财经新闻",
        meta: id,
        action: { tool: "open_finance_article", params: { id } },
      },
    ],
  };
  });
}

export async function runSummarizeIthome(
  params: Record<string, unknown>,
  pageData?: Record<string, unknown>,
): Promise<ToolResult> {
  const id = resolveIthomeArticleId(params, pageData);
  if (!id) {
    return fail(
      "summarize_ithome",
      "article_not_found",
      "请提供 IT 资讯标题关键词，或在新闻页选中文章后说「总结这篇」。",
    );
  }
  const cacheKey = interpretCacheKey("summarize_ithome", { id });
  return withInterpretCache(cacheKey, async () => {
  const { summarizeArticle } = require("../main/ithome/article-ai.ts");
  const res = await summarizeArticle({ id, force: params.force === true });
  if (!res?.ok) {
    return fail("summarize_ithome", res?.reason || "llm_failed", res?.error);
  }
  const text = res.abstract || res.text || "";
  const lines = [text];
  if (Array.isArray(res.keywords) && res.keywords.length > 0) {
    lines.push(`关键词：${res.keywords.slice(0, 6).join("、")}`);
  }
  if (res.cached) lines.push("（持久缓存）");
  return {
    tool: "summarize_ithome",
    ok: true,
    summary: lines.filter(Boolean).join("\n"),
    items: [
      {
        label: "打开 IT 资讯",
        meta: id,
        action: { tool: "open_ithome_article", params: { id } },
      },
    ],
  };
  });
}

/**
 * v3.7.1: query_ithome_digest — IT 新闻 AI 日报（今日汇总）.
 * 走 day-digest 管线 (缓存优先, contentHash 失效才重新生成 — 与新闻页同一份缓存).
 */
export async function runQueryIthomeDigest(
  params: Record<string, unknown>,
): Promise<ToolResult> {
  const bounds: any = require("../main/ithome/date-bounds.ts");
  const rawKey = typeof params.dateKey === "string" ? params.dateKey.trim() : "";
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawKey)
    ? rawKey
    : bounds.todayShanghaiDateKey();
  const { generateDayDigest } = require("../main/ithome/day-digest.ts");
  const res = await generateDayDigest({ dateKey, force: params.force === true });
  if (!res?.ok) {
    const extra =
      res?.reason === "no_articles"
        ? `（${dateKey} 当天没有已拉取的新闻，可在新闻页选择日期后点「拉取资讯」）`
        : undefined;
    return fail("query_ithome_digest", res?.reason || "llm_failed", extra);
  }
  return {
    tool: "query_ithome_digest",
    ok: true,
    summary: `${res.text}\n（${dateKey} · 覆盖 ${res.articleCount} 篇${res.cached ? " · 缓存" : ""}）`,
    items: [
      {
        label: "打开新闻页查看",
        meta: dateKey,
        action: { tool: "navigate", params: { nav: "news", subTab: "ithome" } },
      },
    ],
  };
}
