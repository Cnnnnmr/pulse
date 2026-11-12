/**
 * src/renderer/recent/track.ts
 *
 * 最近活动采集 — 各 tab 调 pushRecent, 主进程负责折叠去重.
 * 2026-08: Worldcup 模块整体下线, 删 trackWorldcupMatchView / trackWorldcupInsight.
 * v3.4: trackFund* 已随投资模块移除.
 */

import { pushRecent } from "./recentStore.ts";

export function trackIthomeView(dateKey: any) {
  if (!dateKey) return;
  const parts = dateKey.split("-");
  const label =
    parts.length >= 3
      ? `查看 IT 新闻 · ${Number(parts[1])}月${Number(parts[2])}日`
      : "查看 IT 新闻";
  pushRecent({
    kind: "ithome-view",
    ref: dateKey || "ithome",
    label,
  });
}

export function trackIthomeFavorite(article: any) {
  if (!article || !article.id) return;
  const title = (article.title || "").trim() || "资讯";
  pushRecent({
    kind: "ithome-favorite",
    ref: article.id,
    label: title.length > 80 ? `${title.slice(0, 80)}…` : title,
  });
}

export function trackIthomeSummary(article: any) {
  if (!article || !article.id) return;
  const title = (article.title || "").trim() || "资讯";
  pushRecent({
    kind: "ithome-summary",
    ref: article.id,
    label: `AI 总结：${title.length > 60 ? title.slice(0, 60) + "…" : title}`,
  });
}

export function trackReminderUpdate(reminder: any) {
  if (!reminder || !reminder.id) return;
  pushRecent({
    kind: "reminder-update",
    ref: reminder.id,
    label: reminder.title || "编辑提醒",
  });
}

export function trackSettingsOpen() {
  pushRecent({
    kind: "settings-open",
    ref: "ai-settings",
    label: "打开 AI 配置",
  });
}

export function trackAppUpgrade(appName: string, detail?: string): void {
  const name = (appName || "").trim() || "应用";
  const label = detail ? `${name} · ${detail}` : `${name} 已升级`;
  pushRecent({
    kind: "app-upgrade",
    ref: name,
    label,
  });
}

export function trackAppCheck(appCount: any) {
  const n = typeof appCount === "number" ? appCount : 0;
  pushRecent({
    kind: "app-check",
    ref: "versions-check",
    label: n > 0 ? `检查了 ${n} 个应用` : "检查了应用更新",
  });
}
