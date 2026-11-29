// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).

import type {} from "electron";
import type { IpcChannelMap } from "../../shared/ipc-contracts";

import * as ithomeNewsStore from "../ithome/news-store";
const _ns: any = ithomeNewsStore;
import { summarizeArticle } from "../ithome/article-ai";
import { fetchAndAttachBody } from "../ithome/article-page-fetcher";
import { generateDayDigest } from "../ithome/day-digest";

export function registerIthomeHandlers(ctx: any) {
  const { safeHandle, getConfig } = ctx;

  function runKeywordWatchlistFromNews(
    news: IpcChannelMap["ithome:load-news"]["result"],
  ) {
    try {
      const articles =
        news && news.articles && typeof news.articles === "object"
          ? Object.values(news.articles)
          : [];
      const headlines = articles
        .filter((a: any) => a && typeof a.title === "string")
        .map((a: any) => ({ title: a.title }));
      const {
        checkWatchlistKeywordUpdates,
        makeWatchlistSendNotification,
      } = require("../watchlist.ts");
      checkWatchlistKeywordUpdates({
        headlines,
        sendNotification: makeWatchlistSendNotification(getConfig),
      });
    } catch {
      /* noop */
    }
  }

  safeHandle("ithome:load-news", async () => _ns.loadAll());

  safeHandle(
    "ithome:refresh-news",
    async (
      _evt: unknown,
      dateKey: IpcChannelMap["ithome:refresh-news"]["args"][0],
    ) => {
    const out = dateKey
      ? await _ns.fetchDay(dateKey)
      : await _ns.refresh();
    if (out && out.ok !== false) {
      const all = await _ns.loadAll();
      runKeywordWatchlistFromNews(all);
    }
    return out;
    },
  );

  safeHandle(
    "ithome:fetch-day",
    async (
      _evt: unknown,
      dateKey: IpcChannelMap["ithome:fetch-day"]["args"][0],
    ) => _ns.fetchDay(dateKey),
  );

  safeHandle(
    "ithome:fetch-article-body",
    async (
      _evt: unknown,
      payload: IpcChannelMap["ithome:fetch-article-body"]["args"][0],
    ) => fetchAndAttachBody({ id: payload && payload.id }),
  );

  safeHandle(
    "ithome:summarize-article",
    async (
      _evt: unknown,
      payload: IpcChannelMap["ithome:summarize-article"]["args"][0],
    ) => summarizeArticle(payload || {}),
  );

  safeHandle(
    "ithome:day-digest",
    async (
      _evt: unknown,
      payload: IpcChannelMap["ithome:day-digest"]["args"][0],
    ) => generateDayDigest(payload || {}),
  );

  safeHandle(
    "ithome:toggle-favorite",
    async (
      _evt: unknown,
      payload: IpcChannelMap["ithome:toggle-favorite"]["args"][0],
    ) => {
    const id = payload && payload.id;
    if (!id || typeof id !== "string") {
      return { ok: false, reason: "invalid_args" };
    }
    return _ns.toggleFavorite(id);
    },
  );

  safeHandle(
    "ithome:mark-read",
    async (
      _evt: unknown,
      id: IpcChannelMap["ithome:mark-read"]["args"][0],
    ) => {
    if (!id || typeof id !== "string") {
      return { ok: false, reason: "invalid_args" };
    }
    return _ns.markArticleRead(id);
    },
  );
}

