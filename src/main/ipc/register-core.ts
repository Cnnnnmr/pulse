// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).

import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { IpcChannelMap } from "../../shared/ipc-contracts";

// ponytail: IPC glue; catch stays unknown. Ceiling: any deps until typed IpcCtx.
function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const { ipcMain }: { ipcMain: IpcMain } = require("electron");
import { runCheckQueued, cancelCheck as cancelRunCheck } from "../check-runner";
import { buildRunCheckDeps } from "../run-check-deps";
import { runBulkUpgrade } from "../bulk-upgrade";
import * as stateStore from "../state-store";
import { aggregate } from "../digest/aggregate";
// v3.0: 升级路径诊断 — bulk-upgrade onProgress 追写 attempt
import { appendAttempt } from "../upgrade-diagnostics";
import * as platform from "../../platform/index";
import { mainLog } from "../log";
import * as lastOpened from "../last-opened";
import * as recentActivity from "../recent-activity";
import { resolveAppBundlePath } from "../../utils/app-paths";

let bulkUpgradeCtrl: any = null;
let bulkUpgradeRunning = false;

export function registerCoreHandlers(ctx: any) {
  const {
    getConfig,
    pool,
    getWindow,
    onCheckComplete,
    getCachedState,
    sendToRenderer,
    safeHandle,
  } = ctx;

  safeHandle("get-config", () => {
    try {
      return getConfig();
    } catch {
      return { check_on_launch: true, apps: [] };
    }
  });

  safeHandle("get-cached-state", () => {
    if (typeof getCachedState !== "function") return null;
    try {
      return getCachedState();
    } catch {
      return null;
    }
  });

  safeHandle("check-updates", async () => {
    const r = await runCheckQueued(
      buildRunCheckDeps({
        getConfig,
        pool,
        getWindow,
        onCheckComplete,
        stateStore,
      }),
      { silent: false },
    );
    // (C3 version history 已退役, 不再 broadcast counts)
    // I2 v1: pinned app 独立通知 (走 electron.Notification + inQuietHours)
    try {
      const { checkWatchlistUpdates } = require("../watchlist.ts");
      const { Notification: ElectronNotification } = require("electron");
      const sendNotification = (n: any) => {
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
        });
      };
      checkWatchlistUpdates({ results: r, sendNotification });
    } catch (err: any) {
      mainLog.warn(
        `[ipc] check-updates watchlist hook failed: ${errMsg(err)}`,
      );
    }
    return r;
  });

  safeHandle(
    "check-updates:cancel",
    (
      _event: IpcMainInvokeEvent,
      jobId: IpcChannelMap["check-updates:cancel"]["args"][0],
    ) => cancelRunCheck(typeof jobId === "string" ? jobId : undefined),
  );

  safeHandle(
    "brew-upgrade",
    async (
      _event: IpcMainInvokeEvent,
      caskName: IpcChannelMap["brew-upgrade"]["args"][0],
    ) => {
    if (!caskName) return { success: false, output: "no cask" };
    const r = await pool.enqueue({
      type: "brew-upgrade",
      payload: { cask: caskName },
    });
    if (r && r.success) {
      try {
        recentActivity.push({
          kind: "app-upgrade",
          ref: String(caskName),
          label: `${caskName} 已升级`,
        });
      } catch {
        /* noop */
      }
    }
    return r;
    },
  );

  safeHandle(
    "bulk-upgrade:start",
    async (
      _event: IpcMainInvokeEvent,
      items: IpcChannelMap["bulk-upgrade:start"]["args"][0],
    ) => {
    if (bulkUpgradeRunning) {
      return { ok: false, reason: "already running" };
    }
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: false, reason: "no items" };
    }
    bulkUpgradeRunning = true;
    bulkUpgradeCtrl = new AbortController();
    const ctrl = bulkUpgradeCtrl;

    runBulkUpgrade({
      items,
      signal: ctrl.signal,
      onProgress: (evt: any) => {
        // v3.0: 把 attempt 写进 state.json (环形缓冲, 单 app max 200).
        // 失败/成功/跳过 都写, 让诊断面板"上次结果"列填上.
        try {
          if (evt && typeof evt.id === "string") {
            const result =
              evt.status === "done"
                ? "success"
                : evt.status === "failed"
                  ? "failed"
                  : evt.status === "skipped"
                    ? "skipped"
                    : "skipped"; // running 时不写
            if (evt.status !== "running") {
              appendAttempt({
                id: evt.id,
                ts: Date.now(),
                result,
                action: evt.action || "none",
                durationMs: typeof evt.durationMs === "number" ? evt.durationMs : undefined,
                error: typeof evt.error === "string" ? evt.error : undefined,
                output: typeof evt.output === "string" ? evt.output : undefined,
              });
            }
          }
        } catch {
          /* 不让诊断写盘破坏升级流程 */
        }
        sendToRenderer("bulk-upgrade:progress", evt);
      },
    })
      .then((summary: any) => {
        try {
          for (const s of summary.succeeded || []) {
            const item = items.find((i: any) => i.id === s.id);
            if (item && item.name) {
              recentActivity.push({
                kind: "app-upgrade",
                ref: item.name,
                label: `${item.name} 已升级`,
              });
            }
          }
        } catch {
          /* noop */
        }
        sendToRenderer("bulk-upgrade:done", summary);
        // (C3 version history 已退役, 不再 broadcast counts)
        if (ctrl === bulkUpgradeCtrl) {
          bulkUpgradeCtrl = null;
          bulkUpgradeRunning = false;
        }
      })
      .catch((err: any) => {
        sendToRenderer("bulk-upgrade:done", {
          succeeded: [],
          failed: [{ id: "?", error: (errMsg(err)) || "unknown" }],
          skipped: [],
          cancelled: false,
        });
        // (C3 version history 已退役, 不再 broadcast counts)
        if (ctrl === bulkUpgradeCtrl) {
          bulkUpgradeCtrl = null;
          bulkUpgradeRunning = false;
        }
      });

    return { ok: true, count: items.length };
    },
  );

  safeHandle("bulk-upgrade:cancel", async () => {
    if (!bulkUpgradeRunning || !bulkUpgradeCtrl) {
      return { ok: false, reason: "not running" };
    }
    bulkUpgradeCtrl.abort();
    return { ok: true };
  });

  safeHandle(
    "get-app-icon",
    async (
      _event: IpcMainInvokeEvent,
      bundlePath: IpcChannelMap["get-app-icon"]["args"][0],
    ) => {
    try {
      const dataUrl = await platform.getAppIcon(bundlePath);
      if (!dataUrl) return { error: "not_found" };
      if (typeof dataUrl !== "string" || dataUrl.length < 30)
        return { error: "invalid" };
      return { dataUrl };
    } catch (err: any) {
      mainLog.warn("[ipc] get-app-icon threw", {
        bundle: bundlePath,
        msg: errMsg(err),
      });
      return { error: "threw" };
    }
    },
  );

  // Win 走 titleBarStyle:'hidden' 把 OS 三键隐藏, renderer 画三个按钮调这里.
  // mac 走 hiddenInset 自带三颗灯, 不调这里. 不做平台守卫 — 调了也对 mac 无副作用
  // (Win 上 hide 行为已存在, mac 上 minimize/close 走 hide 同路径, maximize 走 OS 全屏).
  safeHandle("window:minimize", () => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.minimize();
  });
  safeHandle("window:toggle-maximize", () => {
    const w = getWindow();
    if (!w || w.isDestroyed()) return { maximized: false };
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return { maximized: w.isMaximized() };
  });
  safeHandle("window:close", () => {
    // 走 window.close() 让 isQuitting 守卫在 window.js 接管:
    //   - quit 中 (Cmd+Q / tray quit) → 真退出
    //   - 否则 → hide (tray 模式)
    // 不要直接 w.destroy(), 否则 tray 模式窗口再开不回来.
    const w = getWindow();
    if (w && !w.isDestroyed()) w.close();
  });

  safeHandle("get-mutes", () => {
    try {
      return { mutes: stateStore.getMutes() };
    } catch (err: any) {
      mainLog.warn("[ipc] get-mutes threw", { msg: errMsg(err) });
      return { mutes: {} };
    }
  });

  safeHandle(
    "set-mute",
    (
      _event: unknown,
      name: IpcChannelMap["set-mute"]["args"][0],
      durationSec: IpcChannelMap["set-mute"]["args"][1],
    ) => {
      if (!name || typeof name !== "string") {
        return {
          ok: false,
          reason: "invalid_name",
          mutes: stateStore.getMutes(),
        };
      }
      if (
        typeof durationSec !== "number" ||
        !Number.isFinite(durationSec) ||
        durationSec < 0
      ) {
        return {
          ok: false,
          reason: "invalid_duration",
          mutes: stateStore.getMutes(),
        };
      }
      const untilMs = durationSec === 0 ? 0 : Date.now() + durationSec * 1000;
      const next = stateStore.setMute(name, untilMs, "manual");
      return { ok: true, mutes: next.mutes };
    },
    {
      logMeta: (_evt: unknown, name: IpcChannelMap["set-mute"]["args"][0]) => ({ name }),
      onError: () => ({
        ok: false,
        reason: "threw",
        mutes: stateStore.getMutes(),
      }),
    },
  );

  safeHandle(
    "clear-mute",
    (_event: unknown, name: IpcChannelMap["clear-mute"]["args"][0]) => {
      if (!name || typeof name !== "string") {
        return {
          ok: false,
          reason: "invalid_name",
          mutes: stateStore.getMutes(),
        };
      }
      const next = stateStore.clearMute(name);
      return { ok: true, mutes: next.mutes };
    },
    {
      logMeta: (_evt: unknown, name: IpcChannelMap["clear-mute"]["args"][0]) => ({ name }),
      onError: () => ({
        ok: false,
        reason: "threw",
        mutes: stateStore.getMutes(),
      }),
    },
  );

  safeHandle("get-last-opened", () => {
    try {
      return { lastOpened: stateStore.loadLastOpened() };
    } catch (err: any) {
      mainLog.warn("[ipc] get-last-opened threw", { msg: errMsg(err) });
      return { lastOpened: {} };
    }
  });

  safeHandle("refresh-last-opened", () => {
    const apps = (getConfig() && getConfig().apps) || [];
    const refreshable = apps.filter((a: any) => a && a.name && a.bundle);
    if (refreshable.length === 0) {
      return { ok: true, count: 0 };
    }
    (async () => {
      try {
        const next: Record<string, any> = {};
        await Promise.all(
          refreshable.map(async (a: any) => {
            const bundlePath = platform.resolveAppPath(a.bundle, a);
            try {
              const r = await lastOpened.refreshOne(bundlePath);
              next[a.name] = { ms: r.ms, source: r.source };
            } catch (err: any) {
              mainLog.warn("[ipc] refresh-last-opened item failed", {
                name: a.name,
                msg: errMsg(err),
              });
              next[a.name] = { ms: null, source: "unknown" };
            }
          }),
        );
        stateStore.saveLastOpened(next);
        sendToRenderer("last-opened-updated", { lastOpened: next });
      } catch (err: any) {
        mainLog.warn("[ipc] refresh-last-opened batch failed", {
          msg: errMsg(err),
        });
      }
    })();
    return { ok: true, count: refreshable.length };
  });

  safeHandle("get-active-category", () => {
    try {
      return { activeCategory: stateStore.loadActiveCategory() };
    } catch (err: any) {
      mainLog.warn("[ipc] get-active-category threw", {
        msg: errMsg(err),
      });
      return { activeCategory: "all" };
    }
  });

  safeHandle(
    "save-active-category",
    (_event: unknown, id: IpcChannelMap["save-active-category"]["args"][0]) => {
      if (typeof id !== "string" || id.length === 0) {
        return {
          ok: false,
          reason: "invalid_id",
          activeCategory: stateStore.loadActiveCategory(),
        };
      }
      const next = stateStore.saveActiveCategory(id);
      return { ok: true, activeCategory: next.active_category };
    },
    {
      logMeta: (_evt: unknown, id: IpcChannelMap["save-active-category"]["args"][0]) => ({ id }),
      onError: () => ({
        ok: false,
        reason: "threw",
        activeCategory: stateStore.loadActiveCategory(),
      }),
    },
  );

  // P-N: HomeGrid 落点
  safeHandle("get-last-active-nav", () => {
    try {
      return { lastActiveNav: stateStore.loadLastActiveNav() };
    } catch (err: any) {
      mainLog.warn("[ipc] get-last-active-nav threw", {
        msg: errMsg(err),
      });
      return { lastActiveNav: null };
    }
  });

  safeHandle(
    "save-last-active-nav",
    (_event: unknown, key: IpcChannelMap["save-last-active-nav"]["args"][0]) => {
      if (typeof key !== "string" || key.length === 0) {
        return {
          ok: false,
          reason: "invalid_key",
          lastActiveNav: stateStore.loadLastActiveNav(),
        };
      }
      try {
        const next = stateStore.saveLastActiveNav(key);
        return { ok: true, lastActiveNav: next.last_active_nav };
      } catch (err: any) {
        if (err instanceof TypeError || (err instanceof Error && err.name === "TypeError")) {
          return {
            ok: false,
            reason: "invalid_key",
            lastActiveNav: stateStore.loadLastActiveNav(),
          };
        }
        throw err;
      }
    },
    {
      logMeta: (_evt: unknown, key: IpcChannelMap["save-last-active-nav"]["args"][0]) => ({ key }),
      onError: () => ({
        ok: false,
        reason: "threw",
        lastActiveNav: stateStore.loadLastActiveNav(),
      }),
    },
  );

  // Phase I5: digest IPC handlers
  safeHandle("digest:fetch-sections", () => {
    try {
      const state = stateStore.load() || {};
      // v3.0 beta: 复用 v3 config 的 subscribed_sections 过滤, 跟设置页保持一致
      const cfg: any =
        stateStore.loadDailyDigestConfig && stateStore.loadDailyDigestConfig();
      const subscribed = cfg && Array.isArray(cfg.subscribed_sections)
        ? cfg.subscribed_sections
        : undefined;
      const result = aggregate(state, { now: new Date(), subscribed });
      return { ok: true, ...result };
    } catch (err: any) {
      return {
        ok: false,
        reason: "threw",
        error: errMsg(err),
        sections: [],
        lines: [],
      };
    }
  });

  safeHandle(
    "digest:update-settings",
    (
      _event: unknown,
      cfg: IpcChannelMap["digest:update-settings"]["args"][0],
    ) => {
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
      return { ok: false, reason: "bad_cfg" };
    }
    try {
      stateStore.saveDailyDigest({
        enabled: typeof cfg.enabled === "boolean" ? cfg.enabled : undefined,
        time: typeof cfg.time === "string" ? cfg.time : undefined,
      });
      return { ok: true };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
    },
  );

  // Phase Q6: error aggregator IPC handlers
  safeHandle(
    "error:fetch-entries",
    async (
      _event: unknown,
      opts: IpcChannelMap["error:fetch-entries"]["args"][0],
    ) => {
    try {
      const { getInstance } = require("../bootstrap/error-init.ts");
      const inst = getInstance();
      if (!inst)
        return {
          ok: false,
          reason: "not_initialized",
          entries: [],
          stats: { total: 0, byLevel: {}, skipped: 0 },
        };
      const r = await inst.aggregator.query(opts || {});
      return {
        ok: true,
        entries: r.entries || [],
        stats: r.stats || { total: 0, byLevel: {}, skipped: 0 },
      };
    } catch (err: any) {
      return {
        ok: false,
        reason: "threw",
        error: errMsg(err),
        entries: [],
        stats: { total: 0, byLevel: {}, skipped: 0 },
      };
    }
    },
  );

  safeHandle("error:copy-all", () => {
    try {
      const { getInstance } = require("../bootstrap/error-init.ts");
      const inst = getInstance();
      if (!inst)
        return Promise.resolve({
          ok: false,
          reason: "not_initialized",
          text: "",
        });
      return inst.aggregator.query({}).then((r: any) => ({
        ok: true,
        text: (r.entries || []).map((e: any) => JSON.stringify(e)).join("\n"),
      }));
    } catch (err: any) {
      return Promise.resolve({
        ok: false,
        reason: "threw",
        error: errMsg(err),
        text: "",
      });
    }
  });

  safeHandle("error:export-zip", async () => {
    // Phase Q1 v2: 真实导出 — 把 errors-*.jsonl + raw 日志 + diagnostics
    // 合成一个 .tar.gz 写到桌面. 复用 diagnostics-aggregator.bundleDiagnostics.
    try {
      const { getInstance } = require("../bootstrap/error-init.ts");
      const { bundleDiagnostics } = require("../diagnostics-aggregator.ts");
      const { resolveLogDir } = require("../log.ts");
      const diagnostics = require("../diagnostics.ts");
      const inst = getInstance();
      const mainLogDir = resolveLogDir();
      const errLogDir = inst && inst.aggregator && inst.aggregator.logsDir;
      // 启动 metrics 摘要塞到 extras — drawer 里点导出时已经把当前快照打包.
      const startup = diagnostics.getStartup();
      const metrics = diagnostics.getMetricsSummary();
      const r = await bundleDiagnostics({
        logsDir: errLogDir,
        extraLogsDirs: [mainLogDir].filter((d: any) => d && d !== errLogDir),
        aggregator: inst && inst.aggregator,
        extras: { startup, metrics },
        // outputDir 默认 ~/Desktop (bundleDiagnostics 内置)
      });
      if (!r.ok) return { ok: false, reason: r.error || "bundle_failed" };
      return {
        ok: true,
        path: r.path,
        sizeBytes: r.sizeBytes,
        fileCount: r.fileCount,
      };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
  });

  // Phase Q1 v2: diagnostics IPC — drawer 一次拉全 (startup + metrics + top-5)
  safeHandle(
    "diagnostics:fetch",
    async (
      _event: unknown,
      opts: IpcChannelMap["diagnostics:fetch"]["args"][0],
    ) => {
    try {
      const { getStartup, getMetricsSummary } = require("../diagnostics.ts");
      const { computeTopFailures } = require("../diagnostics-aggregator.ts");
      const { getInstance } = require("../bootstrap/error-init.ts");
      const sinceMs =
        (opts && typeof opts.sinceMs === "number" && opts.sinceMs) ||
        Date.now() - 7 * 24 * 60 * 60 * 1000;
      const topN =
        opts && typeof opts.topN === "number" && opts.topN > 0 ? opts.topN : 5;
      const inst = getInstance();
      let entries = [];
      let stats = { total: 0, byLevel: {}, skipped: 0 };
      if (
        inst &&
        inst.aggregator &&
        typeof inst.aggregator.query === "function"
      ) {
        try {
          const r = await inst.aggregator.query({
            since: sinceMs,
            limit: 5000,
          });
          entries = r.entries || [];
          stats = r.stats || stats;
        } catch {
          /* noop */
        }
      }
      return {
        ok: true,
        startup: getStartup(),
        metrics: getMetricsSummary(),
        topFailures: computeTopFailures(entries, topN),
        stats,
        sinceMs,
      };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
    },
  );

  // Phase Q1 v2: 拉 ring buffer (60 帧) 给 drawer "近期趋势" 用
  safeHandle("diagnostics:fetch-samples", () => {
    try {
      const { getSamples } = require("../diagnostics.ts");
      return { ok: true, samples: getSamples() };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
  });

  // Phase I2 v1: watchlist IPC (pinned apps)
  safeHandle("watchlist:list", () => {
    try {
      return { ok: true, items: stateStore.loadWatchlist() };
    } catch (err: any) {
      return { ok: false, reason: "load_failed", error: errMsg(err) };
    }
  });

  safeHandle(
    "watchlist:add",
    (
      _e: unknown,
      payload: IpcChannelMap["watchlist:add"]["args"][0],
    ) => {
    try {
      const legacyName = payload && payload.appName;
      const type =
        payload && typeof payload.type === "string"
          ? payload.type
          : legacyName
            ? "app"
            : null;
      const ref =
        payload && typeof payload.ref === "string"
          ? payload.ref.trim()
          : typeof legacyName === "string"
            ? legacyName
            : "";
      if (!type || !ref) {
        return { ok: false, reason: "invalid_payload" };
      }
      if (!["app", "keyword"].includes(type)) {
        return { ok: false, reason: "invalid_type" };
      }
      if (type === "keyword" && ref.length > 40) {
        return { ok: false, reason: "keyword_too_long" };
      }
      const list = stateStore.loadWatchlist();
      if (list.some((w: any) => w.type === type && w.ref === ref)) {
        return { ok: true, items: list };
      }
      const entry: Record<string, unknown> = { type, ref, addedAt: Date.now() };
      if (type === "app") entry.lastNotifiedVersion = null;
      if (type === "keyword") entry.lastMatchKey = null;
      const next = [...list, entry];
      stateStore.saveWatchlist(next);
      return { ok: true, items: next };
    } catch (err: any) {
      return { ok: false, reason: "save_failed", error: errMsg(err) };
    }
    },
  );

  safeHandle(
    "watchlist:remove",
    (
      _e: unknown,
      payload: IpcChannelMap["watchlist:remove"]["args"][0],
    ) => {
    try {
      const legacyName = payload && payload.appName;
      const type =
        payload && typeof payload.type === "string"
          ? payload.type
          : legacyName
            ? "app"
            : null;
      const ref =
        payload && typeof payload.ref === "string"
          ? payload.ref
          : typeof legacyName === "string"
            ? legacyName
            : "";
      if (!type || !ref) {
        return { ok: false, reason: "invalid_payload" };
      }
      const key = `${type}:${ref}`;
      const list = stateStore.loadWatchlist();
      const next = list.filter((w: any) => stateStore.watchlistItemKey(w) !== key);
      stateStore.saveWatchlist(next);
      return { ok: true, items: next };
    } catch (err: any) {
      return { ok: false, reason: "save_failed", error: errMsg(err) };
    }
    },
  );

  safeHandle("error:clear-old", () => {
    try {
      const { getInstance } = require("../bootstrap/error-init.ts");
      const inst = getInstance();
      if (!inst)
        return Promise.resolve({
          ok: false,
          reason: "not_initialized",
          removed: 0,
        });
      return inst.aggregator
        .cleanup()
        .then((removed: any) => ({ ok: true, removed }));
    } catch (err: any) {
      return Promise.resolve({
        ok: false,
        reason: "threw",
        error: errMsg(err),
        removed: 0,
      });
    }
  });

  safeHandle("error:open-folder", () => {
    try {
      const { shell } = require("electron");
      const { getInstance } = require("../bootstrap/error-init.ts");
      const inst = getInstance();
      const dir = inst && inst.aggregator && inst.aggregator.logsDir;
      if (!dir) return { ok: false, reason: "no_dir" };
      shell.openPath(dir);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
  });

  safeHandle(
    "error:report",
    (
      _event: unknown,
      entry: IpcChannelMap["error:report"]["args"][0],
    ) => {
    try {
      const { getInstance } = require("../bootstrap/error-init.ts");
      const inst = getInstance();
      if (!inst || !entry) return { ok: false, reason: "no_instance_or_entry" };
      return inst.aggregator
        .append({
          source: "renderer",
          level: entry.level || "error",
          message: entry.message || "unknown",
          stack: entry.stack || "",
          context: { ...(entry.context || {}), kind: "renderer-report" },
        })
        .then((e: any) => ({ ok: true, id: e.id }));
    } catch (err: any) {
      return Promise.resolve({
        ok: false,
        reason: "threw",
        error: errMsg(err),
      });
    }
    },
  );

  // C7 v2.35.0: 检测结果导出 (JSON / CSV → 桌面)
  safeHandle(
    "detect-results:export",
    async (
      _event: unknown,
      opts: IpcChannelMap["detect-results:export"]["args"][0],
    ) => {
    try {
      const { exportDetectResults } = require("../detect-results-export.ts");
      const format = opts && opts.format;
      let state = null;
      if (typeof getCachedState === "function") {
        try {
          state = getCachedState();
        } catch {
          /* noop */
        }
      }
      let pulseVersion = "";
      try {
        pulseVersion = require("../../../package.json").version || "";
      } catch {
        /* noop */
      }
      const r = exportDetectResults({ state, format, pulseVersion });
      if (!r.ok) return { ok: false, reason: r.error || "export_failed" };
      return {
        ok: true,
        path: r.path,
        sizeBytes: r.sizeBytes,
        rowCount: r.rowCount,
        format,
      };
    } catch (err: any) {
      return { ok: false, reason: "threw", error: errMsg(err) };
    }
    },
  );
}

