/**
 * src/renderer/ithome/store.js
 */

import { signal, computed } from "@preact/signals";
import {
  todayShanghaiDateKey,
  articlesForDate,
  favoriteDateKeys,
} from "./news-utils.ts";
import {
  trackIthomeView,
  trackIthomeFavorite,
  trackIthomeSummary,
} from "../recent/track.ts";
import { requireApiMethod } from "../store/store-utils.ts";
import {
  beginDataRequest,
  createDataState,
  rejectData,
  resolveData,
  type DataState,
} from "../../shared/data-state.ts";

export const ithomeArticles = signal<Record<string, any>>({});
export const ithomeDayStats = signal<Record<string, any>>({});
export const ithomeSummaries = signal<Record<string, any>>({});
export const ithomeFavorites = signal<Record<string, any>>({});
export const ithomeNewsTs = signal(0);
export const ithomeNewsLoaded = signal(false);
export const ithomeNewsLoading = signal(false);
export const ithomeNewsError = signal(null);
export const ithomeNewsState = signal<DataState<Record<string, any>>>(
  createDataState({}),
);
export const ithomeSelectedDate = signal(todayShanghaiDateKey());
export const ithomeFavoriteSelectedDate = signal("");
export const ithomeViewMode = signal("news");
export const ithomeReadIds = signal<Record<string, any>>({});
export const ithomeNewIds = signal<Record<string, any>>({});
/** 助手 / 外部入口要选中的文章 id */
export const ithomeSelectedArticleId = signal<string | null>(null);
/**
 * SideNav 未读角标 (I6) — 最近一次刷新新增且未读的文章数.
 * 直接派生自 ithomeNewIds, 行为完全跟随:
 *   读一篇 (markIthomeRead) → -1; 切日期/重启 → 归 0.
 */
export const ithomeUnreadBadge = computed(
  () => Object.keys(ithomeNewIds.value).length
);
export const ithomeSharingIds = signal<Record<string, any>>({});
/** v3.7: 一天新闻汇总分析 — dateKey → digest entry { text, articleCount, generatedAt } */
export const ithomeDayDigests = signal<Record<string, any>>({});
/** 正在生成日报的 dateKey (busy 标记) */
export const ithomeDayDigestBusy = signal<string | null>(null);
/** 日报生成/加载错误, 按 dateKey */
export const ithomeDayDigestError = signal<Record<string, string>>({});

function _applyPayload(data: any, trackNew = false) {
  if (!data) return;
  const articles = data.articles || {};
  const previousArticleIds = new Set(Object.keys(ithomeArticles.value));
  ithomeArticles.value = articles;
  ithomeDayStats.value = data.dayStats || {};
  ithomeSummaries.value = data.summaries || {};
  ithomeFavorites.value = data.favorites || {};
  ithomeNewsTs.value = data.ts || 0;
  ithomeNewsLoaded.value = true;
  ithomeNewsState.value = resolveData(ithomeNewsState.value, articles, {
    source: "live",
    fetchedAt: data.ts || Date.now(),
  });
  // 派生 readIds (从 articles 的 readAt 字段)
  const readIds: Record<string, any> = {};
  for (const a of Object.values(articles) as any[]) {
    if (a && a.id && a.readAt) readIds[a.id] = a.readAt;
  }
  ithomeReadIds.value = readIds;
  // 刷新时只标记相对于上一次 payload 新增且未读的文章。
  // 普通 load（启动/收藏后同步）不应把旧文章重新标成 NEW，
  // 但要清掉已经不在当前缓存或已读的旧标记。
  const nextNewIds: Record<string, any> = {};
  if (trackNew) {
    for (const id of Object.keys(articles)) {
      if (!previousArticleIds.has(id) && !readIds[id]) {
        nextNewIds[id] = 1;
      }
    }
  } else {
    for (const id of Object.keys(ithomeNewIds.value)) {
      if (articles[id] && !readIds[id]) {
        nextNewIds[id] = 1;
      }
    }
  }
  ithomeNewIds.value = nextNewIds;
  _syncFavoriteSelectedDate();
}

function _syncFavoriteSelectedDate() {
  const dates = favoriteDateKeys(ithomeFavorites.value);
  if (dates.length === 0) {
    ithomeFavoriteSelectedDate.value = "";
    return;
  }
  if (!dates.includes(ithomeFavoriteSelectedDate.value)) {
    ithomeFavoriteSelectedDate.value = dates[0];
  }
}

export function isArticleFavorited(id: any) {
  return !!(id && ithomeFavorites.value[id]);
}

export async function loadIthomeNews(options: { trackNew?: boolean } = {}) {
  const loadNews = requireApiMethod("ithomeLoadNews");
  if (!loadNews) return false;
  ithomeNewsState.value = beginDataRequest(ithomeNewsState.value);
  try {
    const r = await loadNews();
    if (r && r.ok !== false) {
      _applyPayload(r, options.trackNew === true);
      return true;
    }
    ithomeNewsState.value = rejectData(
      ithomeNewsState.value,
      (r && (r.error || r.reason)) || "加载新闻失败",
    );
    return false;
  } catch (err) {
    ithomeNewsState.value = rejectData(ithomeNewsState.value, err);
    return false;
  }
}

export async function fetchDayNews(dateKey: string) {
  const fetchDay = requireApiMethod("ithomeFetchDay");
  if (!fetchDay) {
    return { ok: false, reason: "ipc_unavailable" };
  }
  if (ithomeNewsLoading.value) {
    return { ok: false, reason: "busy" };
  }
  ithomeNewsLoading.value = true;
  ithomeNewsState.value = beginDataRequest(ithomeNewsState.value);
  ithomeNewsError.value = null;
  try {
    const r = await fetchDay(dateKey);
    if (!r || !r.ok) {
      const reason = (r && r.reason) || "fetch_failed";
      const map = {
        not_current_month: "只能查看本月内的新闻",
        future_date: "不能选择未来日期",
        invalid_date: "日期无效",
        parse_empty: "该日期暂无新闻数据（可能是太早的日期或网站暂时无法访问）",
        parse_failed: "新闻页面解析失败，可能是网站结构变化，请稍后重试",
        fetch_failed: "拉取失败，请检查网络连接后重试",
        network_failed: "网络连接失败，请检查网络或代理设置",
        busy: "正在加载中，请稍候",
        ipc_unavailable: "系统通信异常，请重启应用",
      };
      ithomeNewsError.value = map[reason as keyof typeof map] || reason;
      ithomeNewsState.value = rejectData(ithomeNewsState.value, ithomeNewsError.value);
      return r || { ok: false, reason: "fetch_failed" };
    }
    await loadIthomeNews({ trackNew: true });
    return r;
  } catch (err: any) {
    ithomeNewsError.value = (err && err.message) || "拉取异常";
    ithomeNewsState.value = rejectData(ithomeNewsState.value, ithomeNewsError.value);
    return { ok: false, reason: "threw" };
  } finally {
    ithomeNewsLoading.value = false;
  }
}

export async function refreshIthomeNews() {
  return fetchDayNews(ithomeSelectedDate.value);
}

export async function setIthomeSelectedDate(dateKey: string) {
  const prev = ithomeSelectedDate.value;
  ithomeSelectedDate.value = dateKey;
  ithomeNewsError.value = null;
  ithomeNewIds.value = {};
  if (dateKey && dateKey !== prev) {
    trackIthomeView(dateKey);
  }
  const cached = articlesForDate(ithomeArticles.value, dateKey);
  if (cached.length === 0) {
    await fetchDayNews(dateKey);
  }
}

export async function summarizeIthomeArticle(
  id: string,
  force: number | boolean = 0,
) {
  const summarize = requireApiMethod("ithomeSummarizeArticle");
  if (!summarize) {
    return { ok: false, reason: "ipc_unavailable" };
  }
  const r = await summarize({ id, force });
  if (r && r.ok && r.text) {
    const nextSummary: any = {
      text: r.text,
      abstract: r.abstract || "",
      keywords: Array.isArray(r.keywords) ? r.keywords : [],
      domain: r.domain || "",
      impact: r.impact || "",
      generatedAt: Date.now(),
    };
    for (const key of [
      "whyImportant",
      "risks",
      "followUps",
      "evidence",
      "completeness",
    ]) {
      if (!Object.prototype.hasOwnProperty.call(r, key)) continue;
      if (["risks", "followUps", "evidence"].includes(key)) {
        nextSummary[key] = Array.isArray(r[key]) ? r[key] : [];
      } else {
        nextSummary[key] = r[key] || "";
      }
    }
    ithomeSummaries.value = {
      ...ithomeSummaries.value,
      [id]: nextSummary,
    };
    const article =
      ithomeArticles.value[id] ||
      (ithomeFavorites.value[id] && ithomeFavorites.value[id].article);
    if (article) trackIthomeSummary(article);
  }
  return r;
}

/**
 * v3.7: 一天新闻汇总分析 — 生成/读取指定日期的新闻日报。
 * 结果缓存进 ithomeDayDigests signal; 后端按 contentHash 缓存, force 时重算。
 */
export async function fetchIthomeDayDigest(dateKey: string, force = false) {
  if (!dateKey) return { ok: false, reason: "invalid_args" };
  const digestApi = requireApiMethod("ithomeDayDigest");
  if (!digestApi) {
    return { ok: false, reason: "ipc_unavailable" };
  }
  if (ithomeDayDigestBusy.value) {
    return { ok: false, reason: "busy" };
  }
  ithomeDayDigestBusy.value = dateKey;
  const nextErrors = { ...ithomeDayDigestError.value };
  delete nextErrors[dateKey];
  ithomeDayDigestError.value = nextErrors;
  try {
    const r = await digestApi({ dateKey, force });
    if (r && r.ok && r.text) {
      ithomeDayDigests.value = {
        ...ithomeDayDigests.value,
        [dateKey]: {
          dateKey,
          text: r.text,
          articleCount: r.articleCount || 0,
          generatedAt: r.generatedAt || Date.now(),
          cached: Boolean(r.cached),
        },
      };
      return r;
    }
    const reason = (r && r.reason) || (r && r.error) || "digest_failed";
    const reasonMap: Record<string, string> = {
      no_articles: "当天没有可汇总的新闻",
      config_missing: "未配置 AI，请先在设置里配置 Provider 与 API Key",
      api_key_missing: "未配置 API Key，请先在设置里保存 API Key",
      unsupported_provider: "当前 AI Provider 不受支持，请检查 AI 设置",
      model_missing: "未配置模型，请检查 AI 设置",
      budget_exceeded: "今日 token 预算已用尽",
      circuit_open: "AI 服务熔断中，请稍后重试",
      llm_failed: "AI 生成失败，请稍后重试",
      busy: "已有汇总任务进行中，请稍候",
    };
    ithomeDayDigestError.value = {
      ...ithomeDayDigestError.value,
      [dateKey]: reasonMap[reason] || reason,
    };
    return r || { ok: false, reason: "digest_failed" };
  } catch (err: any) {
    ithomeDayDigestError.value = {
      ...ithomeDayDigestError.value,
      [dateKey]: (err && err.message) || "digest_threw",
    };
    return { ok: false, reason: "threw" };
  } finally {
    ithomeDayDigestBusy.value = null;
  }
}

export async function fetchIthomeArticleBody(id: string) {
  const fetchBody = requireApiMethod("ithomeFetchArticleBody");
  if (!fetchBody) {
    return { ok: false, reason: "ipc_unavailable", body: "" };
  }
  if (!id || typeof id !== "string") {
    return { ok: false, reason: "invalid_args", body: "" };
  }
  const r = await fetchBody({ id });
  if (r && r.ok && r.body) {
    const article = ithomeArticles.value[id];
    if (article) {
      ithomeArticles.value = {
        ...ithomeArticles.value,
        [id]: { ...article, body: r.body },
      };
    }
    const favorite = ithomeFavorites.value[id];
    if (favorite && favorite.article) {
      ithomeFavorites.value = {
        ...ithomeFavorites.value,
        [id]: { ...favorite, article: { ...favorite.article, body: r.body } },
      };
    }
  }
  return r || { ok: false, reason: "fetch_failed", body: "" };
}

export async function markIthomeRead(id: string) {
  if (!id) return { ok: false, reason: "invalid_args" };
  const now = Date.now();
  // 1. 乐观更新 readIds signal
  ithomeReadIds.value = { ...ithomeReadIds.value, [id]: now };
  // 2. 从 newIds 移除
  if (ithomeNewIds.value[id]) {
    const next = { ...ithomeNewIds.value };
    delete next[id];
    ithomeNewIds.value = next;
  }
  // 3. 同步更新 article.readAt in-memory
  if (ithomeArticles.value[id]) {
    ithomeArticles.value = {
      ...ithomeArticles.value,
      [id]: { ...ithomeArticles.value[id], readAt: now },
    };
  }
  // 4. 异步落盘 (fire-and-forget)
  const markRead = requireApiMethod("ithomeMarkRead");
  if (markRead) {
    try {
      await markRead(id);
    } catch {
      /* ignore — signal 已是 source of truth */
    }
  }
  return { ok: true };
}

export async function toggleIthomeFavorite(id: string) {
  const toggleFavorite = requireApiMethod("ithomeToggleFavorite");
  if (!toggleFavorite) {
    return { ok: false, reason: "ipc_unavailable" };
  }
  const wasFav = isArticleFavorited(id);
  const r = await toggleFavorite({ id });
  if (r && r.ok) {
    await loadIthomeNews();
    if (!wasFav && r.favorited) {
      const article =
        ithomeArticles.value[id] ||
        (ithomeFavorites.value[id] && ithomeFavorites.value[id].article);
      if (article) trackIthomeFavorite(article);
    }
  }
  return r;
}

export function setIthomeViewMode(mode: any) {
  ithomeViewMode.value = mode === "favorites" ? "favorites" : "news";
  ithomeNewIds.value = {};
  if (ithomeViewMode.value === "favorites") {
    _syncFavoriteSelectedDate();
  }
}

export function setIthomeFavoriteSelectedDate(dateKey: any) {
  ithomeFavoriteSelectedDate.value = dateKey;
  ithomeNewIds.value = {};
}

export async function bootstrapIthomeTab() {
  const today = todayShanghaiDateKey();
  ithomeSelectedDate.value = today;
  await loadIthomeNews();
  if (articlesForDate(ithomeArticles.value, today).length === 0) {
    await fetchDayNews(today);
  }
}

export async function shareIthomeArticle(id: any) {
  if (!id) return { ok: false, reason: "invalid_args" };
  // 乐观锁
  ithomeSharingIds.value = { ...ithomeSharingIds.value, [id]: true };
  const shareCard = requireApiMethod("ithomeShareCard");
  if (!shareCard) {
    ithomeSharingIds.value = { ...ithomeSharingIds.value, [id]: false };
    return { ok: false, reason: "ipc_unavailable" };
  }
  try {
    const r = await shareCard(id);
    return r || { ok: false, reason: "unknown" };
  } catch (err: any) {
    return { ok: false, reason: "threw", error: err && err.message };
  } finally {
    const next = { ...ithomeSharingIds.value };
    delete next[id];
    ithomeSharingIds.value = next;
  }
}

/**
 * P-N+ (2026-07-10): 切到 'news' tab 时清 IT 新闻子 tab 未读角标 (跟 clearWechatHotUnreadBadge 等价).
 * 不动 ithomeReadIds (持久化已读文章), 只清当前刷新产生的 newIds.
 * ponytail: 跟原 ithome 独立 nav 的 setIthomeViewMode / setIthomeFavoriteSelectedDate 行为一致 — 切走即清.
 */
export function clearIthomeUnreadBadge() {
  if (Object.keys(ithomeNewIds.value).length === 0) return;
  ithomeNewIds.value = {};
}

export function resolveIthomeArticleId(query: string): string | null {
  const raw = String(query || "").trim();
  if (!raw) return null;
  const q = raw.toLowerCase();
  const articles = Object.values(ithomeArticles.value || {}) as Array<{
    id?: string;
    title?: string;
  }>;
  for (const article of articles) {
    if (!article?.id) continue;
    if (String(article.id) === raw) return String(article.id);
    const title = String(article.title || "").toLowerCase();
    if (title && (title.includes(q) || q.includes(title))) {
      return String(article.id);
    }
  }
  return null;
}

export function openIthomeArticle(opts: {
  id?: string;
  title?: string;
}): boolean {
  const id =
    (opts.id && String(opts.id).trim()) ||
    (opts.title ? resolveIthomeArticleId(opts.title) : null);
  if (!id) return false;
  ithomeSelectedArticleId.value = id;
  return true;
}
