/**
 * src/main/watchlist.ts
 *
 * I2 v1: pinned app 升级通知 + keyword 热搜/新闻匹配
 * v3.4: fund/metal watch 类型已随投资模块移除。
 *
 * Spec: docs/superpowers/specs/2026-06-23-i2-watchlist-design.md
 */

import { Notification as ElectronNotification } from "electron";
import * as stateStore from "./state-store";
import { mainLog } from "./log";
import { inQuietHours } from "./notification-policy";

type WatchItem = {
  type?: string;
  ref?: string;
  appName?: string;
  lastNotifiedVersion?: string;
  latestVersion?: string;
  lastMatchKey?: string;
};

function appRef(w: WatchItem | null | undefined): string | null {
  if (!w) return null;
  if (w.type === "app" || !w.type) return w.ref || w.appName || null;
  return null;
}

function mergeWatchlistPatches(watchlist: WatchItem[], patches: any[]): WatchItem[] {
  const byKey = new Map(
    patches.map((p: any) => [stateStore.watchlistItemKey(p), p]),
  );
  return watchlist.map((w: any) => {
    const patch = byKey.get(stateStore.watchlistItemKey(w));
    return patch ? { ...w, ...patch } : w;
  });
}

type PersistDeps = {
  watchlist: WatchItem[];
  saveWatchlist?: (_w: WatchItem[]) => void;
  sendNotification?: ((_n: { title: string; body: string }) => void) | null;
  log?: any;
};

function persistAndNotify(deps: PersistDeps, out: any, notifyFn: (_it: any) => { title: string; body: string }) {
  const {
    watchlist,
    saveWatchlist = stateStore.saveWatchlist,
    sendNotification = null,
    log = mainLog,
  } = deps;
  const hasWork =
    (out.items && out.items.length > 0) ||
    (out.baselines && out.baselines.length > 0);
  if (!hasWork) return out;

  let updated = watchlist;
  if (out.baselines && out.baselines.length > 0) {
    updated = mergeWatchlistPatches(updated, out.baselines);
  }
  if (out.items && out.items.length > 0) {
    updated = mergeWatchlistPatches(updated, out.items);
  }

  try {
    saveWatchlist(updated);
  } catch (err: any) {
    if (log && typeof log.warn === "function") {
      log.warn(`[watchlist] saveWatchlist failed: ${err && err.message}`);
    }
  }

  if (typeof sendNotification === "function" && out.items) {
    for (const it of out.items) {
      try {
        sendNotification(notifyFn(it));
      } catch (err: any) {
        if (log && typeof log.warn === "function") {
          log.warn(
            `[watchlist] sendNotification failed: ${err && err.message}`,
          );
        }
      }
    }
  }
  return out;
}

/**
 * @param getConfig
 * @returns
 */
export function makeWatchlistSendNotification(getConfig?: () => any) {
  return (n: { title: string; body: string }) => {
    const cfg = typeof getConfig === "function" ? getConfig() || {} : {};
    const notif = cfg.notifications || {};
    if (
      notif.quiet_hours_start &&
      notif.quiet_hours_end &&
      inQuietHours(new Date(), notif.quiet_hours_start, notif.quiet_hours_end)
    ) {
      return;
    }
    if (
      !ElectronNotification.isSupported ||
      !ElectronNotification.isSupported()
    ) {
      return;
    }
    new ElectronNotification({
      title: n.title,
      body: n.body,
      silent: false,
    }).show();
  };
}

export type CheckResult = {
  checked: number;
  notified: number;
  items: any[];
  baselines: any[];
};

/**
 * @param results
 * @param watchlist
 */
export function checkWatchlistUpdatesPure(results: any[], watchlist: WatchItem[]): CheckResult {
  if (!Array.isArray(watchlist) || watchlist.length === 0) {
    return { checked: 0, notified: 0, items: [], baselines: [] };
  }
  if (!Array.isArray(results)) {
    return { checked: 0, notified: 0, items: [], baselines: [] };
  }
  const byName = new Map<string, any>();
  for (const r of results) {
    if (r && typeof r.name === "string") byName.set(r.name, r);
  }
  const items: any[] = [];
  let checked = 0;
  for (const w of watchlist) {
    if (w.type !== "app") continue;
    checked++;
    const name = appRef(w);
    if (!name) continue;
    const r = byName.get(name);
    if (!r || !r.hasUpdate) continue;
    if (w.lastNotifiedVersion === r.latestVersion) continue;
    items.push({
      type: "app",
      ref: name,
      lastNotifiedVersion: r.latestVersion,
      latestVersion: r.latestVersion,
    });
  }
  return { checked, notified: items.length, items, baselines: [] };
}

/**
 * @param watchlist
 * @param headlines
 */
export function checkWatchlistKeywordUpdatesPure(watchlist: WatchItem[], headlines: any[]): CheckResult {
  if (!Array.isArray(watchlist) || watchlist.length === 0) {
    return { checked: 0, notified: 0, items: [], baselines: [] };
  }
  if (!Array.isArray(headlines)) {
    return { checked: 0, notified: 0, items: [], baselines: [] };
  }
  const items: any[] = [];
  const baselines: any[] = [];
  let checked = 0;

  for (const w of watchlist) {
    if (w.type !== "keyword") continue;
    checked++;
    const kw = w.ref;
    if (!kw) continue;
    const lower = kw.toLowerCase();
    const hit = headlines.find(
      (h: any) =>
        h &&
        typeof h.title === "string" &&
        h.title.toLowerCase().includes(lower),
    );
    if (!hit) continue;

    if (w.lastMatchKey == null) {
      baselines.push({ type: "keyword", ref: kw, lastMatchKey: hit.title });
      continue;
    }
    if (w.lastMatchKey === hit.title) continue;

    items.push({
      type: "keyword",
      ref: kw,
      lastMatchKey: hit.title,
      matchTitle: hit.title,
    });
  }

  return { checked, notified: items.length, items, baselines };
}

type CheckDeps = {
  watchlist?: WatchItem[];
  saveWatchlist?: (_w: WatchItem[]) => void;
  sendNotification?: ((_n: any) => void) | null;
  log?: any;
  results?: any[];
  headlines?: any[];
};

export function checkWatchlistUpdates(deps: CheckDeps = {}): CheckResult {
  const {
    results,
    watchlist = stateStore.loadWatchlist(),
    sendNotification = null,
    saveWatchlist = stateStore.saveWatchlist,
    log = mainLog,
  } = deps;
  const out = checkWatchlistUpdatesPure(results || [], watchlist);
  if (out.notified === 0 && out.baselines.length === 0) return out;
  return persistAndNotify(
    { watchlist, saveWatchlist, sendNotification, log },
    out,
    (it: any) => ({
      title: `⭐ ${it.ref} 升级`,
      body: `新版本 ${it.latestVersion}`,
    }),
  );
}

export function checkWatchlistKeywordUpdates(deps: CheckDeps = {}): CheckResult {
  const {
    headlines,
    watchlist = stateStore.loadWatchlist(),
    sendNotification = null,
    saveWatchlist = stateStore.saveWatchlist,
    log = mainLog,
  } = deps;
  const out = checkWatchlistKeywordUpdatesPure(watchlist, headlines || []);
  if (out.notified === 0 && out.baselines.length === 0) return out;
  return persistAndNotify(
    { watchlist, saveWatchlist, sendNotification, log },
    out,
    (it: any) => ({
      title: `🔍 关键词「${it.ref}」`,
      body: it.matchTitle,
    }),
  );
}
