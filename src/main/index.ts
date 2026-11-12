/**
 * src/main/index.ts
 *
 * 主进程入口（spec §6 + 任务约束）:
 *   - 单实例锁 + lifecycle
 *   - worker pool / window / tray / ipc
 *   - 启动时 config + category + AI wiring + 各类 scheduler
 *
 * 编排层 — 业务拆到 ./bootstrap/*.ts.
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 触发原因: esbuild 看到 `export`/`import * as` 等 ESM
//          关键字就用 `__esm` 包装, 把模块级 `var path = ...` 暴露到外层作用域, 导致
//          `path = require("path")` 被改名 pathN, post-build path rewrite
//          (scripts/build-main.cjs) 匹配不到 `path.join(...)` 字面量.
//          走 __commonJS 包装则与现有 .js 模块同形, path 保留裸名. 升级路径: esbuild
//          升级到支持按模块声明命名空间隔离后再切回 ESM 风格.
import type {} from "electron";

import { app, BrowserWindow, ipcMain } from "electron";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";

// 旧版 safeStorage 使用 "pulse Safe Storage"；必须在 app.whenReady() 前
// 保持小写 service name，否则旧用户的加密 key 无法解密。
// 详见 https://github.com/electron/electron/issues/45328
if (app && typeof app.setName === "function") {
  try {
    app.setName("pulse");
  } catch {
    /* noop — vitest 环境里 app 可能不可用 */
  }
}

// CursorDetector 读取 vscdb 依赖 node:sqlite，必须在 app.whenReady() 前启用。
try {
  if (
    app &&
    app.commandLine &&
    typeof app.commandLine.appendSwitch === "function"
  ) {
    app.commandLine.appendSwitch("experimental-sqlite");
  }
} catch {
  /* noop — vitest load-smoke 环境里 app 是 undefined */
}

import { WorkerPool } from "../workers/pool";
import { createWindowManager } from "./window";
import { createTrayManager } from "./tray";
import { registerIpcHandlers } from "./ipc/index";
import { createSearchIndex } from "./search/search-index";
import { registerSearchIpc } from "./ipc/register-search";
import { startDailySummaryJob } from "./digest/daily-summary-job";
import { bootstrapAiUsage } from "./bootstrap/ai-usage";
const {
  initStateRecovery,
  takeRecoveryEvent,
} = require("./bootstrap/state-init.ts");
import { initErrorCapture } from "./bootstrap/error-init";
import { mainLog, detectLog } from "./log";
import * as stateStore from "./state-store";
import * as aiStorage from "../ai-sessions/storage";
import { HttpClient } from "./http-client";
import { computePoolSize } from "./pool-size";
import { auditTimers, clearAllManaged } from "./timer-registry";
import { markBootstrapDone } from "./diagnostics";
import * as reminders from "./reminders";
import * as recentActivity from "./recent-activity";

const {
  ARCH,
  CONFIG_PATH,
  PROJECT_ROOT,
  loadConfig,
} = require("./bootstrap/config.ts");
const {
  loadCategoryConfig,
  classifyUnmappedAppsByLLM,
  primeLLMCacheFromDisk,
} = require("./bootstrap/category.ts");
import { initAiTasksWiring } from "./bootstrap/ai-tasks";
const {
  startRemindersScheduler,
  wireRecentActivityListener,
  startAutoCheckTimer,
  makeRefreshLastOpenedAfterCheck,
  startSelfUpdateTimer,
  startLeaderboardScheduler,
} = require("./bootstrap/schedulers.ts");
const {
  createSender,
  installErrorGuardBridge,
} = require("./bootstrap/send-to-renderer.ts");
const {
  setTrayManager: registerTrayManager,
} = require("./bootstrap/tray-init.ts");

const httpClient = new HttpClient();

// ponytail: bootstrap entry glue; catch stays unknown. Ceiling: any deps until BootstrapDeps.
function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

let isQuitting = false;
let pool: any = null;
let trayMgr: any = null;
let winMgr: any = null;
let aiUsageScheduler: any = null;
let runtimeConfigRef: { current: any } = { current: null };

function getWindow() {
  return winMgr && winMgr.getWindow();
}

const sendToRenderer = createSender({ getWindow });

installErrorGuardBridge(sendToRenderer);

/**
 * Bootstrap 子阶段: 启动自更新 timer + 注册 tray 推送.
 *
 * @param {{getTrayMgr: () => object|null}} ctx
 * @returns {{ handle: object|null }} selfUpdateHandle (IPC handler 需读 controller)
 */
function initSelfUpdateTimer(ctx: any) {
  let selfUpdateHandle: any = null;

  function pushSelfUpdateToTray(state: any = null) {
    try {
      const tray = ctx.getTrayMgr();
      if (tray) {
        const nextState = state ||
          (selfUpdateHandle && selfUpdateHandle.controller
            ? selfUpdateHandle.controller.getState()
            : null);
        if (nextState) tray.setSelfUpdateState(nextState);
      }
    } catch (err: any) {
      mainLog.warn(`[self-update] push to tray failed: ${errMsg(err)}`);
    }
  }

  try {
    selfUpdateHandle = startSelfUpdateTimer({
      // 周期检查仅在系统空闲时运行；手动检查不受限。
      getPowerIdleState: () => {
        try {
          const { powerMonitor } = require("electron");
          if (
            powerMonitor &&
            typeof powerMonitor.getSystemIdleState === "function"
          ) {
            return powerMonitor.getSystemIdleState(120);
          }
          return null;
        } catch {
          return null;
        }
      },
      logSkip: (reason: any) =>
        mainLog.info(`[self-update] 6h tick skipped (${reason})`),
      onStateChange: (state: any) => {
        pushSelfUpdateToTray(state);
        sendToRenderer("self-update:state", state);
      },
      // macOS 菜单栏应用: quitAndInstall 前必须清 tray + 关窗拦截, 否则进程挂着,
      // Squirrel 已暂存更新但要等用户手动退出再开才生效.
      prepareQuitAndInstall: () => {
        isQuitting = true;
        if (trayMgr) {
          try {
            trayMgr.dispose();
          } catch {
            /* noop */
          }
          try {
            registerTrayManager(null);
          } catch {
            /* noop */
          }
          trayMgr = null;
        }
        try {
          const {
            BrowserWindow,
            autoUpdater: nativeUpdater,
          } = require("electron");
          for (const win of BrowserWindow.getAllWindows()) {
            if (win.isDestroyed()) continue;
            win.removeAllListeners("close");
          }
          // Squirrel.Mac 发 before-quit-for-update 后强制 exit（tray 场景 app.quit 常不够）
          if (
            process.platform === "darwin" &&
            nativeUpdater &&
            typeof nativeUpdater.once === "function"
          ) {
            nativeUpdater.once("before-quit-for-update", () => {
              try {
                app.exit(0);
              } catch {
                /* noop */
              }
            });
          }
        } catch {
          /* noop */
        }
      },
    });
  } catch (err: any) {
    mainLog.warn(`[self-update] bootstrap failed: ${errMsg(err)}`);
  }

  return { handle: selfUpdateHandle };
}

/**
 * Bootstrap 子阶段: category config + 历史缓存注入 + LLM 分类 fire-and-forget.
 */
function initCategoryAndLlm() {
  loadCategoryConfig();

  // 历史 cache 必须同步注入，保证首屏分类可用。
  primeLLMCacheFromDisk({ stateStore });

  // LLM 分类保持 fire-and-forget，避免阻塞启动。
  const earlyConfig = (() => {
    try {
      return loadConfig();
    } catch {
      return null;
    }
  })();
  if (earlyConfig) {
    runtimeConfigRef.current = earlyConfig;
    classifyUnmappedAppsByLLM(earlyConfig, { stateStore }).catch((err: any) => {
      mainLog.warn(`[bootstrap] LLM classify rejected: ${errMsg(err)}`);
    });
  }
}

/**
 * Bootstrap 子阶段: 单实例锁. 拿不到就 app.quit() 退出.
 * @returns {boolean} 是否拿到锁 (false 时 caller 应直接 return)
 */
function acquireSingleInstanceLock() {
  const tLock = Date.now();
  const gotLock =
    process.env.BENCH === "1" ? true : app.requestSingleInstanceLock();
  if (!gotLock) {
    mainLog.warn("single-instance lock failed, quitting");
    app.quit();
    return { gotLock: false, ms: 0 };
  }
  app.on("second-instance", () => {
    if (winMgr) winMgr.showWindow();
  });
  return { gotLock: true, ms: Date.now() - tLock };
}

/**
 * Bootstrap 子阶段: 启动 worker pool + onProgress/onLog 钩子.
 * @returns {{ ms: number }}
 */
function initWorkerPool() {
  const tPool = Date.now();
  const workerScript = path.join(
    __dirname,
    "..",
    "workers",
    "detect-worker.js",
  );
  const poolSize = computePoolSize();
  pool = new WorkerPool({
    size: poolSize,
    workerScript,
    workerOpts: { workerData: { arch: ARCH, platform: process.platform } },
    onProgress: (payload: any) => {
      const w = getWindow();
      if (w && !w.isDestroyed()) {
        w.webContents.send("check-progress", payload);
      }
    },
    onLog: (level: any, text: any, id: any, meta: any) => {
      const m =
        meta && typeof meta === "object" ? { wid: id, ...meta } : { wid: id };
      if (text) m.note = text;
      detectLog._write(level || "INFO", "", m);
    },
  });
  pool.start();
  mainLog.info(`worker pool started: size=${pool.size}`);
  return { ms: Date.now() - tPool };
}

/**
 * Bootstrap 子阶段: 创建主窗口 + 推 recovery event.
 * @param {object} runtimeConfig
 * @returns {{ ms: number }}
 */
function createMainWindow(runtimeConfig: any) {
  const tWindow = Date.now();
  winMgr = createWindowManager({
    config: runtimeConfig,
    getIsQuitting: () => isQuitting,
    preloadPath: path.join(PROJECT_ROOT, "dist", "preload.js"),
    indexPath: path.join(PROJECT_ROOT, "index.html"),
  });
  winMgr.createWindow();
  // 等 renderer 开始加载后再推送一次恢复事件。
  setImmediate(() => {
    const evt = takeRecoveryEvent();
    if (!evt) return;
    sendToRenderer("state:recovered", evt);
    mainLog.info(
      `state.json recovery pushed to renderer: reason=${evt.reason} backup=${evt.backup || "(none)"}`,
    );
  });
  // 闲鱼模块已移除 (v3.4): warm-start/notify 钩子一并拆除
  return { ms: Date.now() - tWindow };
}

/**
 * Bootstrap 子阶段: tray 安装. 大量回调闭包 winMgr/getWindow, 必须在 window 之后.
 * @returns {{ ms: number }}
 */
function installTray(selfUpdateHandle: any = null) {
  const tTrayStart = Date.now();
  try {
    trayMgr = createTrayManager({
      getConfig: () => runtimeConfigRef.current || { apps: [] },
      getConfigPath: () => CONFIG_PATH,
      onCheck: () => {
        const w = getWindow();
        if (w && !w.isDestroyed()) w.webContents.send("start-check");
      },
      onSelfUpdateCheck: () => {
        try {
          const result = selfUpdateHandle && selfUpdateHandle.triggerNow
            ? selfUpdateHandle.triggerNow()
            : null;
          if (result && typeof result.catch === "function") {
            result.catch((err: any) => {
              mainLog.warn(`[self-update] tray check failed: ${errMsg(err)}`);
            });
          }
        } catch (err: any) {
          mainLog.warn(`[self-update] tray check failed: ${errMsg(err)}`);
        }
      },
      onOpenPanel: () => winMgr && winMgr.showWindow(),
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
      onFocusUpdate: (data: any) => {
        if (winMgr) winMgr.showWindow();
        const w = getWindow();
        if (w && !w.isDestroyed()) {
          w.webContents.send("tray:focus", {
            tab: "versions",
            rowName: data && data.rowName,
            action: data && data.action,
          });
        }
      },
      onThemeChange: (mode: any) => {
        const w = getWindow();
        if (w && !w.isDestroyed()) {
          w.webContents.send("theme:changed", { mode, source: "tray" });
        }
      },
      onOpenTrayConfig: () => {
        if (winMgr) winMgr.showWindow();
        const w = getWindow();
        if (w && !w.isDestroyed()) {
          try {
            w.show();
          } catch {
            /* noop */
          }
          try {
            w.focus();
          } catch {
            /* noop */
          }
          try {
            w.webContents.send("tray:open-config");
          } catch {
            /* noop */
          }
        }
      },
    });
    trayMgr.install();
    if (selfUpdateHandle && selfUpdateHandle.controller) {
      trayMgr.setSelfUpdateState(selfUpdateHandle.controller.getState());
    }
    registerTrayManager(trayMgr);
    try {
      trayMgr.setTrayMenuPrefs(stateStore.loadTrayMenuPrefs());
    } catch (err: any) {
      mainLog.warn(`tray menu prefs load failed: ${errMsg(err)}`);
    }
    mainLog.info(`tray installed: ${Date.now() - tTrayStart}ms`);
  } catch (err: any) {
    mainLog.error(`tray install failed: ${errMsg(err)}`);
  }
  return { ms: Date.now() - tTrayStart };
}

/**
 * Bootstrap 子阶段: AI 用量 cache + 30min 自动刷新 scheduler.
 */
function initAiUsageTray() {
  aiUsageScheduler = null;
  try {
    const { createAiUsageCache } = require("./ai-usage-cache.ts");
    const {
      createAiUsageRefreshScheduler,
    } = require("./ai-usage-refresh-scheduler.ts");
    const aiUsageCache = createAiUsageCache({});
    if (trayMgr) {
      trayMgr.setAiUsage(aiUsageCache.getTraySummaryMap());
    }
    mainLog.info("ai-usage tray initialized (read-only from state.json)");

    aiUsageScheduler = createAiUsageRefreshScheduler({
      trayMgr,
      getConfig: () => runtimeConfigRef.current,
      sendToRenderer: require("./bootstrap/send-to-renderer.ts").sendToRenderer,
      deps: {
        stateStore: {
          loadSnapshotProvider: stateStore.loadAiUsageSnapshotProvider,
          saveSnapshotProvider: stateStore.saveAiUsageSnapshotProvider,
          loadHistoryProvider: stateStore.loadAiUsageHistoryProvider,
          appendHistoryProvider: stateStore.appendAiUsageHistoryDayProvider,
        },
        storage: {
          loadApiKey: (pid: any) => {
            try {
              return aiStorage.loadApiKey(pid);
            } catch {
              return null;
            }
          },
        },
        MiniMaxQuotaClient: require("../ai-usage/client.js").MiniMaxQuotaClient,
        GlmQuotaClient: require("../ai-usage/client-glm.js").GlmQuotaClient,
        CodexQuotaClient: require("../ai-usage/client-codex.js").CodexQuotaClient,
        pushEvent: () => {},
      },
      alertDeps: {
        providers: ["minimax", "glm", "codex"],
        loadHistoryProvider: stateStore.loadAiUsageHistoryProvider,
        loadAlertPrefs: stateStore.loadAiUsageAlertPrefs,
        saveAlertPrefs: stateStore.saveAiUsageAlertPrefs,
        listTasks: async (dateKey: any) => {
          const wiring = (globalThis as any).__pulse_aiTasks;
          if (!wiring || !wiring.engine) return { tasks: [] };
          return wiring.engine.listTasks(dateKey);
        },
      },
    });
    aiUsageScheduler.start({ intervalMs: 30 * 60 * 1000, deferInitial: true });
    mainLog.info("ai-usage tray refresh scheduler started (every 30min)");
  } catch (err: any) {
    mainLog.warn(`ai-usage tray init failed: ${errMsg(err)}`);
  }
}

/**
 * Bootstrap 子阶段: 注册全部 IPC handler (主 IPC + search + daily digest).
 * @param {object} selfUpdateHandle - self-update controller, IPC handler 读
 * @returns {{ ms: number }}
 */
function registerAllIpc(selfUpdateHandle: any) {
  const tIpc = Date.now();
  const refreshLastOpenedAfterCheck = makeRefreshLastOpenedAfterCheck({
    runtimeConfigRef,
    stateStore,
    sendToRenderer,
  });

  registerIpcHandlers({
    getConfig: () => runtimeConfigRef.current,
    pool,
    getWindow,
    getCachedState: () => stateStore.load(),
    onCheckComplete: (results: any, staleNames: any) => {
      if (trayMgr) {
        trayMgr.setResults(results, staleNames);
        const count = results.filter((r: any) => r.has_update).length;
        trayMgr.setBadge(count);
      }
      try {
        stateStore.saveAll(results);
      } catch (err: any) {
        mainLog.warn(`state save failed: ${errMsg(err)}`);
      }
      refreshLastOpenedAfterCheck();
    },
    getSelfUpdateController: () =>
      selfUpdateHandle && selfUpdateHandle.controller
        ? selfUpdateHandle.controller
        : null,
  });
  mainLog.info(`ipc registered`);

  // A3: 全文搜索 — 启动构建索引 + 注册 IPC + 注入各模块 setter (实时 upsert)
  try {
    const searchIndex = createSearchIndex();
    (globalThis as any).__pulse_searchIndex = searchIndex;
    registerSearchIpc({ ipcMain, searchIndex, stateStore });
    const { registerReleaseNotes } = require("./release-notes.ts");
    registerReleaseNotes({ ipcMain, app });
    stateStore.setSearchIndex(searchIndex);
    reminders.setSearchIndex(searchIndex);
    require("./ithome/news-store.ts").setSearchIndex(searchIndex);
    // ponytail: Q4 v2 — 索引构建延后, 不阻塞 window load / markBootstrapDone
    setImmediate(() => {
      try {
        const tSearch = Date.now();
        searchIndex.buildFromState(stateStore.load());
        mainLog.info(
          `search index built (deferred): ${searchIndex.size()} docs in ${Date.now() - tSearch}ms`,
        );
      } catch (err: any) {
        mainLog.warn(`[search] deferred build failed: ${errMsg(err)}`);
      }
    });
  } catch (err: any) {
    mainLog.warn(`search index init failed: ${errMsg(err)}`);
  }

  // Phase I5: start daily digest scheduler. setInterval(60s) ticks; the job
  // gates on enabled + last_push_date. We use setInterval so the bootstrap
  // completes immediately without waiting for the first tick.
  try {
    startDailySummaryJob({
      getState: () => {
        try {
          return stateStore.load() || {};
        } catch {
          return {};
        }
      },
      setState: (partial: any) => {
        try {
          if (partial && partial.daily_digest) {
            stateStore.saveDailyDigest(partial.daily_digest);
          }
        } catch (err: any) {
          mainLog.warn(
            `[digest] saveDailyDigest failed: ${errMsg(err)}`,
          );
        }
      },
      getConfig: () =>
        runtimeConfigRef.current || { apps: [], notifications: {} },
      sendNotification: (n: any) => {
        try {
          const { Notification: ElectronNotification } = require("electron");
          if (
            !ElectronNotification.isSupported ||
            !ElectronNotification.isSupported()
          ) {
            mainLog.warn(
              "[digest] notification not supported on this platform",
            );
            return;
          }
          const note = new ElectronNotification({
            title: n.title,
            body: n.body,
            silent: false,
          });
          note.on("click", () => {
            try {
              if (winMgr) winMgr.showWindow();
              const w = getWindow();
              if (w && !w.isDestroyed())
                w.webContents.send("digest:open", {
                  date: new Date().toISOString().slice(0, 10),
                });
            } catch (err: any) {
              mainLog.warn(
                `[digest] notification click failed: ${errMsg(err)}`,
              );
            }
          });
          note.show();
        } catch (err: any) {
          mainLog.warn(
            `[digest] sendNotification threw: ${errMsg(err)}`,
          );
        }
      },
      // v3.0 beta: 推送后落盘 BriefingSnapshot
      saveBriefingSnapshot: (entry: any) => {
        try {
          stateStore.saveBriefingSnapshot(entry);
        } catch (err: any) {
          mainLog.warn(
            `[digest] saveBriefingSnapshot failed: ${errMsg(err)}`,
          );
        }
      },
    });
    mainLog.info("daily digest job started");
  } catch (err: any) {
    mainLog.warn(`[digest] job bootstrap failed: ${errMsg(err)}`);
  }
  return { ms: Date.now() - tIpc };
}

/**
 * Bootstrap 子阶段: 启动 ai-usage warmup + reminders/recent/auto-check timer.
 * 步骤 7.4 / 7.5 / 8.
 */
function startSchedulers() {
  // 延后 AI usage warmup，避免阻塞 bootstrap 同步段。
  setImmediate(() => {
    bootstrapAiUsage(
      {
        stateStore: {
          loadSnapshotProvider: stateStore.loadAiUsageSnapshotProvider,
          saveSnapshotProvider: stateStore.saveAiUsageSnapshotProvider,
          loadHistoryProvider: stateStore.loadAiUsageHistoryProvider,
          appendHistoryProvider: stateStore.appendAiUsageHistoryDayProvider,
        },
        storage: require("../ai-sessions/storage.js"),
        MiniMaxQuotaClient: require("../ai-usage/client.js").MiniMaxQuotaClient,
        GlmQuotaClient: require("../ai-usage/client-glm.js").GlmQuotaClient,
        CodexQuotaClient: require("../ai-usage/client-codex.js").CodexQuotaClient,
        sendToRenderer,
      },
      { warmup: true, registerIpc: false },
    );
  });

  startRemindersScheduler({ reminders, getWindow, sendToRenderer });
  wireRecentActivityListener({ recentActivity, sendToRenderer });
  startAutoCheckTimer({
    runtimeConfigRef,
    pool,
    getWindow,
    trayMgr,
    stateStore,
  });
  // AI 榜单每日同步（启动延迟预暖 + 每日拉取；graceful）
  startLeaderboardScheduler({});

  // P1: userData 缓存统一 GC（Chromium Cache / 死目录 / leaderboard 兜底）
  // 延迟 30s，避开冷启动关键路径；unref 不挡退出。
  try {
    const { scheduleCacheGc } = require("./cache-gc.ts");
    const userData = app.getPath("userData");
    scheduleCacheGc({ userData, delayMs: 30_000, logger: mainLog });
  } catch (err: any) {
    mainLog.warn(`[cache-gc] schedule failed: ${errMsg(err)}`);
  }
}

async function bootstrap() {
  const t0 = Date.now();
  const statePath = stateStore.initStateStorePaths();
  mainLog.info(`state store path: ${statePath}`);

  const ctx = { getTrayMgr: () => trayMgr };

  // IPC 注册时读取 self-update controller，因此必须先初始化。
  const { handle: selfUpdateHandle } = initSelfUpdateTimer(ctx);

  try {
    initErrorCapture({ sendToRenderer });
    mainLog.info("error capture enabled");
  } catch (err: any) {
    mainLog.warn(`[error-init] failed: ${errMsg(err)}`);
  }
  // 必须先恢复 state，后续模块才能读取可靠基线。
  initStateRecovery();
  try {
    const st = fs.statSync(statePath);
    if (st && st.size > 5 * 1024 * 1024) {
      mainLog.warn(
        `[db-health] state.json size=${(st.size / 1024 / 1024).toFixed(2)}MB exceeds 5MB threshold. ` +
          `Consider splitting large collection fields into separate files (see docs/db-migration-assessment.md).`,
      );
    }
  } catch {
    /* ENOENT 等不阻塞启动 */
  }
  mainLog.info(
    `boot pid=${process.pid} arch=${ARCH} platform=${process.platform}`,
  );

  const timings = {
    lock: 0,
    config: 0,
    pool: 0,
    window: 0,
    tray: 0,
    ipc: 0,
    total: 0,
  };

  initCategoryAndLlm();

  // 1) 单实例锁
  const lockResult = acquireSingleInstanceLock();
  if (!lockResult.gotLock) return;
  timings.lock = lockResult.ms;

  // 2) config (再读一次以保证最新; 早期读是给 LLM 用)
  const tConfig = Date.now();
  const runtimeConfig = loadConfig();
  runtimeConfigRef.current = runtimeConfig;
  mainLog.info(
    `config loaded: ${(runtimeConfig.apps || []).length} apps, check_on_launch=${runtimeConfig.check_on_launch}`,
  );
  timings.config = Date.now() - tConfig;

  // 2.5) AI 任务总结 wiring
  initAiTasksWiring({ stateStore });

  // 3) dock 隐藏
  try {
    if (process.env.PULSE_HIDE_DOCK === "1") {
      (app.dock as any)?.hide?.();
    }
  } catch {
    /* noop */
  }

  // 4) worker pool
  const poolOut = initWorkerPool();
  timings.pool = poolOut.ms;

  // 5) window
  const windowOut = createMainWindow(runtimeConfig);
  mainLog.info(`window created: ${windowOut.ms}ms`);
  timings.window = windowOut.ms;

  // 6) tray
  const trayOut = installTray(selfUpdateHandle);
  timings.tray = trayOut.ms;

  // 6.5) ai-usage tray
  initAiUsageTray();

  // 7) ipc
  const ipcOut = registerAllIpc(selfUpdateHandle);
  timings.ipc = ipcOut.ms;

  // 7.4 + 7.5 + 8) schedulers
  startSchedulers();

  // 启动埋点
  timings.total = Date.now() - t0;
  mainLog.event({
    tray: `${timings.tray}ms`,
    window: `${timings.window}ms`,
    total: `${timings.total}ms`,
    apps: (runtimeConfig.apps || []).length,
  });
}

if (app && typeof app.whenReady === "function") {
  app.whenReady().then(() => {
    try {
      const audit = auditTimers(
        path.join(__dirname, "..", "tests", "fixtures", "timer-audit"),
        { logger: mainLog },
      );
      mainLog.info(
        `[timer-registry] startup audit summary: total=${audit.total} clean=${audit.clean} orphan=${audit.orphan} debounce=${audit.debounce} dupSchedule=${audit.dupSchedule}`,
      );
    } catch (err: any) {
      mainLog.warn(
        `[timer-registry] startup audit failed: ${errMsg(err)}`,
      );
    }

    // lifecycle handler 依赖 bootstrap 初始化的闭包状态。
    bootstrap()
      .then(() => {
        markBootstrapDone();
      })
      .catch((err: any) => {
        mainLog.error(`bootstrap failed: ${errMsg(err)}`);
        try {
          app.quit();
        } catch {
          /* noop */
        }
      });

    app.once("before-quit", () => {
      try {
        const { stopAllJobs } = require("./scheduler.ts");
        stopAllJobs();
      } catch {
        /* scheduler 模块可选 */
      }
      try {
        const cleared = clearAllManaged();
        if (cleared > 0) {
          mainLog.info(
            `[timer-registry] before-quit cleared ${cleared} managed timer(s)`,
          );
        }
      } catch (err: any) {
        mainLog.warn(
          `[timer-registry] before-quit clearAllManaged failed: ${errMsg(err)}`,
        );
      }
    });
  });

  app.on("window-all-closed", () => {
    // macOS: 不退出
  });

  app.on("activate", () => {
    if (winMgr) {
      winMgr.showWindow();
    } else {
      const wins = BrowserWindow.getAllWindows();
      if (wins.length > 0) {
        const w = wins[0];
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
        if (process.platform === "darwin") {
          try {
            w.moveTop();
          } catch {
            /* noop */
          }
        }
      }
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
    if (pool) {
      try {
        pool.stop();
      } catch {
        /* noop */
      }
    }
    if (trayMgr) {
      try {
        trayMgr.dispose();
      } catch {
        /* noop */
      }
      try {
        registerTrayManager(null);
      } catch {
        /* noop */
      }
    }
    if (aiUsageScheduler) {
      try {
        aiUsageScheduler.stop();
      } catch {
        /* noop */
      }
    }
    mainLog.info("app quitting");
  });
}

module.exports = {
  loadConfig,
  ARCH,
  CONFIG_PATH,
};
