import { contextBridge, ipcRenderer } from "electron";
import type { IpcRendererEvent } from "electron";
import type { Callback, PlatformInfo, Unsubscribe } from "./src/shared/preload-types";
import type {
  AiLeaderboardApiContract,
  AppInfoApiContract,
  AiPromptsApiContract,
  AiSessionsApiContract,
  AiSharedConfigApiContract,
  AiTaskSummaryUpdatedPayload,
  AiTasksApiContract,
  AiSessionsConfigUpdatedPayload,
  AiReadmeParsePayload,
  AiAdviceApiContract,
  AiFeedbackApiContract,
  TokenBudgetApiContract,
  MutesApiContract,
  LastOpenedApiContract,
  LastOpenedUpdatedPayload,
  WindowApiContract,
  OpenUrlApiContract,
  BulkUpgradeApiContract,
  BulkUpgradeProgressPayload,
  BulkUpgradeSummary,
  NavigationPersistenceApiContract,
  ConfigStateApiContract,
  CheckProgressPayload,
  CheckStartedPayload,
  CheckDetectingPayload,
  CheckFinishedPayload,
  TrayFocusPayload,
  SidenavBadgePayload,
  StateRecoveredPayload,
  MainErrorPayload,
  UpgradeActionsApiContract,
  GithubApiContract,
  VaultApiContract,
  UpdateCheckApiContract,
  VersionsApiContract,
  AiUsageApiContract,
  DigestApiContract,
  DigestOpenPayload,
  AiUsageUpdatedPayload,
  DiagnosticsApiContract,
  ErrorAppendedPayload,
  ConfigPortabilityApiContract,
  CoreEventsApiContract,
  FinanceApiContract,
  IthomeApiContract,
  IthomeArticleIdPayload,
  IthomeSummarizePayload,
  RecentApiContract,
  RecentUpdatedPayload,
  ReleaseNotesApiContract,
  ReminderFiredPayload,
  ReminderOpenModalPayload,
  RemindersApiContract,
  SelfUpdateApiContract,
  SelfUpdateState,
  SearchApiContract,
  PulseTrayApiContract,
  ThemeControlApiContract,
  ThemeChangedPayload,
  WechatHotApiContract,
  WechatHotPayload,
  MoviesPayload,
  ConcertsPayload,
  WatchlistApiContract,
  IpcChannelMap,
} from "./src/shared/ipc-contracts";

export const platformInfo: PlatformInfo = {
  platform: process.platform,
};

function subscribe<T>(channel: string, cb: Callback<T>): Unsubscribe {
  const handler = (_evt: IpcRendererEvent, data: unknown) =>
    cb(data as T);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

function subscribeVoid(channel: string, cb: () => void): Unsubscribe {
  const handler = (_evt: IpcRendererEvent) => cb();
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

/**
 * Typed invoke boundary for channels that have entered IpcChannelMap.
 * Keeping the cast here confines Electron's untyped invoke surface to one
 * place; individual bridge methods then expose their domain argument/result.
 */
function invokeChannel<C extends keyof IpcChannelMap>(
  channel: C,
  ...args: IpcChannelMap[C]["args"]
): Promise<IpcChannelMap[C]["result"]> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcChannelMap[C]["result"]>;
}

export const api = {
  getConfig: () => invokeChannel("get-config"),
  getCachedState: () => invokeChannel("get-cached-state"),
  appGetVersion: () => invokeChannel("app:get-version"),
  searchQuery: (q: string, source: string | null = null) =>
    invokeChannel("search:query", { q, source }),
  searchUpsert: (doc: IpcChannelMap["search:upsert"]["args"][0]) =>
    invokeChannel("search:upsert", doc),
  checkUpdates: () => invokeChannel("check-updates"),
  cancelCheck: (jobId?: IpcChannelMap["check-updates:cancel"]["args"][0]) =>
    invokeChannel("check-updates:cancel", jobId),
  brewUpgrade: (cask: IpcChannelMap["brew-upgrade"]["args"][0]) =>
    invokeChannel("brew-upgrade", cask),
  getAppIcon: (bundlePath: IpcChannelMap["get-app-icon"]["args"][0]) =>
    invokeChannel("get-app-icon", bundlePath),

  onCheckProgress: (cb: Callback<CheckProgressPayload>) =>
    subscribe("check-progress", cb),
  onCheckStarted: (cb: Callback<CheckStartedPayload>) =>
    subscribe("check-started", cb),
  onCheckDetecting: (cb: Callback<CheckDetectingPayload>) =>
    subscribe("check-detecting", cb),
  onStartCheck: (cb: () => void) => subscribeVoid("start-check", cb),
  onAutoCheckFinished: (cb: Callback<CheckFinishedPayload>) =>
    subscribe("auto-check-finished", cb),
  onCheckFinished: (cb: Callback<CheckFinishedPayload>) =>
    subscribe("check-finished", cb),
  // v2.22: 菜单栏点击更新行 → renderer 接收定位指令
  onTrayFocus: (cb: Callback<TrayFocusPayload>) =>
    subscribe("tray:focus", cb),

  // Bulk Upgrade (Phase22)
  bulkUpgradeStart: (items: IpcChannelMap["bulk-upgrade:start"]["args"][0]) =>
    invokeChannel("bulk-upgrade:start", items),
  bulkUpgradeCancel: () => invokeChannel("bulk-upgrade:cancel"),
  onBulkUpgradeProgress: (cb: Callback<BulkUpgradeProgressPayload>) =>
    subscribe("bulk-upgrade:progress", cb),
  onBulkUpgradeDone: (cb: Callback<BulkUpgradeSummary>) =>
    subscribe("bulk-upgrade:done", cb),

  // Phase27: Mutes (per-app静音)
  getMutes: () => invokeChannel("get-mutes"),
  setMute: (
    name: IpcChannelMap["set-mute"]["args"][0],
    durationSec: IpcChannelMap["set-mute"]["args"][1],
  ) => invokeChannel("set-mute", name, durationSec),
  clearMute: (name: IpcChannelMap["clear-mute"]["args"][0]) =>
    invokeChannel("clear-mute", name),

  // Phase29: Last-opened (per-app 最近打开)
  getLastOpened: () => invokeChannel("get-last-opened"),
  refreshLastOpened: () => invokeChannel("refresh-last-opened"),
  onLastOpenedUpdated: (cb: Callback<LastOpenedUpdatedPayload>) =>
    subscribe("last-opened-updated", cb),

  // Phase A (App Categorization): active category tab
  getActiveCategory: () => invokeChannel("get-active-category"),
  saveActiveCategory: (
    id: IpcChannelMap["save-active-category"]["args"][0],
  ) => invokeChannel("save-active-category", id),

  // P-N: HomeGrid 落点
  getLastActiveNav: () => invokeChannel("get-last-active-nav"),
  saveLastActiveNav: (
    key: IpcChannelMap["save-last-active-nav"]["args"][0],
  ) => invokeChannel("save-last-active-nav", key),

  // AI 任务总结 (重做版): 按需扫描 + 按需生成
  listAiTasks: (
    opts?: IpcChannelMap["ai-tasks:list"]["args"][0],
  ) => invokeChannel("ai-tasks:list", opts),
  summarizeAiTasks: (
    opts: IpcChannelMap["ai-tasks:summarize"]["args"][0],
  ) => invokeChannel("ai-tasks:summarize", opts),
  onAiTaskSummaryUpdated: (cb: Callback<AiTaskSummaryUpdatedPayload>) =>
    subscribe("ai-task-summary-updated", cb),
  // 跳到原始 session (任务卡 "查看原始" 用)
  openSession: (target: IpcChannelMap["ai-sessions:open-session"]["args"][0]) =>
    invokeChannel("ai-sessions:open-session", target),

  // Phase B6c (AI Sessions Settings): safeStorage API key + config
  setAiKey: (
    providerId: IpcChannelMap["ai-sessions:set-key"]["args"][0],
    apiKey: IpcChannelMap["ai-sessions:set-key"]["args"][1],
  ) => invokeChannel("ai-sessions:set-key", providerId, apiKey),
  clearAiKey: (providerId: IpcChannelMap["ai-sessions:clear-key"]["args"][0]) =>
    invokeChannel("ai-sessions:clear-key", providerId),
  hasAiKey: (providerId: IpcChannelMap["ai-sessions:has-key"]["args"][0]) =>
    invokeChannel("ai-sessions:has-key", providerId),
  aiHealthcheck: (opts: IpcChannelMap["ai-sessions:healthcheck"]["args"][0]) =>
    invokeChannel("ai-sessions:healthcheck", opts),
  getAiSessionsConfig: () => invokeChannel("ai-sessions:get-config"),
  saveAiSessionsConfig: (
    cfg: IpcChannelMap["ai-sessions:save-config"]["args"][0],
  ) => invokeChannel("ai-sessions:save-config", cfg),
  onAiSessionsConfigUpdated: (cb: Callback<AiSessionsConfigUpdatedPayload>) =>
    subscribe("ai-sessions-config-updated", cb),

  // A7: AI prompt 模板化
  aiPromptsLoad: () => invokeChannel("ai-prompts:load"),
  aiPromptsSave: (prompts: IpcChannelMap["ai-prompts:save"]["args"][0]) =>
    invokeChannel("ai-prompts:save", prompts),
  aiPromptsReset: (key: IpcChannelMap["ai-prompts:reset"]["args"][0]) =>
    invokeChannel("ai-prompts:reset", key),
  upgradeAdviceFetch: (opts: IpcChannelMap["upgrade-advice:fetch"]["args"][0]) =>
    invokeChannel("upgrade-advice:fetch", opts),
  // v3.0 alpha: 升级路径诊断
  upgradeDiagnosticsFetch: () =>
    invokeChannel("upgrade-diagnostics:fetch", undefined),
  // v3.0 alpha: 早报设置 + 预览
  briefingFetchConfig: () =>
    invokeChannel("briefing:fetch-config", undefined),
  briefingSaveConfig: (
    patch: IpcChannelMap["briefing:save-config"]["args"][0],
  ) => invokeChannel("briefing:save-config", patch),
  briefingPreview: () => invokeChannel("briefing:preview", undefined),
  // v3.0 beta: snapshot + 导出
  briefingSnapshotFetch: () =>
    invokeChannel("briefing:snapshot:fetch", undefined),
  briefingExport: (
    opts: IpcChannelMap["briefing:export"]["args"][0],
  ) => invokeChannel("briefing:export", opts),
  briefingShowInFolder: (
    opts: IpcChannelMap["briefing:show-in-folder"]["args"][0],
  ) => invokeChannel("briefing:show-in-folder", opts),
  // v3.1: renderer 检查完 GitHub release 后把有更新的项目推给早报
  briefingIngestGithubReleases: (
    items: IpcChannelMap["briefing:ingest-github-releases"]["args"][0],
  ) => invokeChannel("briefing:ingest-github-releases", items),
  // v3.2: CLI 包 (npm/pip/brew) 版本监控
  cliPackagesFetch: () => invokeChannel("cli-packages:fetch", undefined),
  cliPackagesRefresh: () => invokeChannel("cli-packages:refresh", undefined),
  cliPackagesToggleIgnore: (
    opts: IpcChannelMap["cli-packages:toggle-ignore"]["args"][0],
  ) => invokeChannel("cli-packages:toggle-ignore", opts),
  changelogRiskFetch: (opts: IpcChannelMap["changelog-risk:fetch"]["args"][0]) =>
    invokeChannel("changelog-risk:fetch", opts),
  changelogSummaryFetch: (
    opts: IpcChannelMap["changelog-summary:fetch"]["args"][0],
  ) => invokeChannel("changelog-summary:fetch", opts),
  feedbackRecord: (payload: IpcChannelMap["feedback:record"]["args"][0]) =>
    invokeChannel("feedback:record", payload),
  feedbackExport: () => invokeChannel("feedback:export"),
  tokenBudgetGet: () => invokeChannel("token-budget:get"),
  tokenBudgetSet: (payload: IpcChannelMap["token-budget:set"]["args"][0]) =>
    invokeChannel("token-budget:set", payload),
  configExport: (pulseVersion: string = "") =>
    invokeChannel("config:export", pulseVersion),
  configImportLoad: () => invokeChannel("config:import-load"),
  configImportApply: (
    payload: IpcChannelMap["config:import-apply"]["args"][0],
  ) => invokeChannel("config:import-apply", payload),
  onAiPromptsUpdated: (cb: () => void) => {
    const handler = (_evt: IpcRendererEvent) => cb();
    ipcRenderer.on("ai-prompts-updated", handler);
    return () => ipcRenderer.removeListener("ai-prompts-updated", handler);
  },

  // P10: 主题切换顶层 bridge (renderer/index.tsx bootstrap + theme-manager 都用)
  // v3.4 起为唯一入口 (原 metalsApi 上的副本已随投资模块移除)
  themeGet: () => invokeChannel("theme:get"),
  themeSet: (mode: IpcChannelMap["theme:set"]["args"][0]) =>
    invokeChannel("theme:set", mode),
  onThemeChanged: (cb: Callback<ThemeChangedPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as ThemeChangedPayload);
    ipcRenderer.on("theme:changed", handler);
    return () => ipcRenderer.removeListener("theme:changed", handler);
  },

  // v2.13 AI 用量 (Minimax coding plan)
  aiUsageGetCached: () => invokeChannel("ai-usage:get-cached"),
  aiUsageFetch: (opts: IpcChannelMap["ai-usage:fetch"]["args"][0]) =>
    invokeChannel("ai-usage:fetch", opts),
  aiUsageAlertPrefsGet: () => invokeChannel("ai-usage:alert-prefs:get"),
  aiUsageAlertPrefsSet: (
    patch: IpcChannelMap["ai-usage:alert-prefs:set"]["args"][0],
  ) => invokeChannel("ai-usage:alert-prefs:set", patch),
  onAiUsageUpdated: (cb: Callback<AiUsageUpdatedPayload>) =>
    subscribe("ai-usage-updated", cb),
  onSidenavBadge: (cb: Callback<SidenavBadgePayload>) =>
    subscribe("sidenav:badge", cb),

  // Phase Q8: state.json corruption self-recovery banner
  onStateRecovered: (cb: Callback<StateRecoveredPayload>) =>
    subscribe("state:recovered", cb),

  // Phase I5: daily digest
  digestFetchSections: () => invokeChannel("digest:fetch-sections"),
  digestUpdateSettings: (
    cfg: IpcChannelMap["digest:update-settings"]["args"][0],
  ) => invokeChannel("digest:update-settings", cfg),
  onDigestOpen: (cb: Callback<DigestOpenPayload>) =>
    subscribe("digest:open", cb),

  // Phase Q6: error aggregator
  errorFetchEntries: (opts: IpcChannelMap["error:fetch-entries"]["args"][0]) =>
    invokeChannel("error:fetch-entries", opts),
  errorCopyAll: () => invokeChannel("error:copy-all"),
  errorExportZip: (opts?: IpcChannelMap["error:export-zip"]["args"][0]) =>
    invokeChannel("error:export-zip", opts),
  errorClearOld: (opts?: IpcChannelMap["error:clear-old"]["args"][0]) =>
    invokeChannel("error:clear-old", opts),
  errorOpenFolder: () => invokeChannel("error:open-folder"),
  errorReport: (entry: IpcChannelMap["error:report"]["args"][0]) =>
    invokeChannel("error:report", entry),
  // Phase Q1 v2: diagnostics drawer
  diagnosticsFetch: (opts: IpcChannelMap["diagnostics:fetch"]["args"][0]) =>
    invokeChannel("diagnostics:fetch", opts),
  diagnosticsFetchSamples: () => invokeChannel("diagnostics:fetch-samples"),
  // C7 v2.35.0: 检测结果导出
  detectResultsExport: (
    opts: IpcChannelMap["detect-results:export"]["args"][0],
  ) => invokeChannel("detect-results:export", opts),
  // I2 v1: watchlist (pinned apps)
  watchlistList: () => invokeChannel("watchlist:list"),
  watchlistAdd: (
    payload: string | IpcChannelMap["watchlist:add"]["args"][0],
  ) =>
    invokeChannel(
      "watchlist:add",
      typeof payload === "string" ? { appName: payload } : payload,
    ),
  watchlistRemove: (
    payload: string | IpcChannelMap["watchlist:remove"]["args"][0],
  ) =>
    invokeChannel(
      "watchlist:remove",
      typeof payload === "string" ? { appName: payload } : payload,
    ),
  // ON: release notes onboarding (nested form, 跟 spec §3.4 一致)
  releaseNotes: {
    getCurrent: () => invokeChannel("release-notes:get-current"),
    getVersion: (
      version: IpcChannelMap["release-notes:get-version"]["args"][0],
    ) => invokeChannel("release-notes:get-version", version),
    markSeen: (version: IpcChannelMap["release-notes:mark-seen"]["args"][0]) =>
      invokeChannel("release-notes:mark-seen", version),
  },
  onErrorAppended: (cb: Callback<ErrorAppendedPayload>) =>
    subscribe("error:appended", cb),

  // Phase C2: per-app snooze (C2 功能已退役, 移除)
  // setAppSnooze / clearAppSnooze IPC 已删除


  getAiSharedConfig: () => invokeChannel("ai:get-shared-config"),
  aiChat: (opts: IpcChannelMap["ai:chat"]["args"][0]) =>
    invokeChannel("ai:chat", opts),
  aiChatCancel: () => invokeChannel("ai:chat-cancel"),
  // P3-12: 助手会话持久化备份 (state.json assistantThreads)
  assistantThreadsSave: (
    payload: IpcChannelMap["assistant-threads:save"]["args"][0],
  ) => invokeChannel("assistant-threads:save", payload),
  assistantThreadsLoad: () => invokeChannel("assistant-threads:load"),
  onAiChatDelta: (cb: Callback<{ delta: string }>) =>
    subscribe("ai:chat-delta", cb),
  onAiChatStatus: (cb: Callback<{ status: string }>) =>
    subscribe("ai:chat-status", cb),
  // P3-15: 工具结果即时展示 (渐进式)
  onAiChatToolResults: (cb: Callback<{ toolResults: unknown }>) =>
    subscribe("ai:chat-tool-results", cb),
  // P3-13: 助手多模态 — 当前页面截图 (返回 data:image/png;base64,...)
  assistantScreenshot: () => invokeChannel("assistant:screenshot"),
  // 长期记忆管理 (设置页)
  assistantMemoryList: () => invokeChannel("assistant-memory:list"),
  // 工具调用审计（只读诊断入口；写入由 Agent 循环的 onAudit 完成）
  assistantAuditList: (limit?: number) =>
    invokeChannel("assistant-audit:list", limit),
  assistantAuditClear: () => invokeChannel("assistant-audit:clear"),
  assistantMemoryRemove: (
    payload: IpcChannelMap["assistant-memory:remove"]["args"][0],
  ) => invokeChannel("assistant-memory:remove", payload),
  assistantMemoryClear: () => invokeChannel("assistant-memory:clear"),
  assistantMemoryAutoExtract: (
    payload: IpcChannelMap["assistant-memory:auto-extract"]["args"][0],
  ) => invokeChannel("assistant-memory:auto-extract", payload),

  // Universal "open URL in system browser" bridge (validated http/https in main process).
  openUrl: (url: IpcChannelMap["open-url:open"]["args"][0]) =>
    invokeChannel("open-url:open", url),

  // 微信热搜 (v2.24)
  wechatHotLoad: () => invokeChannel("wechat-hot:load"),
  wechatHotRefresh: () => invokeChannel("wechat-hot:refresh"),
  wechatHotLoadRead: () => invokeChannel("wechat-hot:load-read"),
  wechatHotMarkRead: (
    title: IpcChannelMap["wechat-hot:mark-read"]["args"][0],
  ) => invokeChannel("wechat-hot:mark-read", title),
  onWechatHotUpdated: (cb: Callback<WechatHotPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as WechatHotPayload);
    ipcRenderer.on("wechat-hot:updated", handler);
    return () => ipcRenderer.removeListener("wechat-hot:updated", handler);
  },

  // 电影模块（热映 / 即将上映 / 详情）
  moviesLoad: () => invokeChannel("movies:load"),
  moviesRefresh: (cityId?: IpcChannelMap["movies:refresh"]["args"][0]) =>
    invokeChannel("movies:refresh", cityId),
  moviesDetail: (movieId: IpcChannelMap["movies:detail"]["args"][0]) =>
    invokeChannel("movies:detail", movieId),
  moviesTmdbKeyGet: () => invokeChannel("movies:tmdb-key-get"),
  moviesTmdbKeySet: (key: IpcChannelMap["movies:tmdb-key-set"]["args"][0]) =>
    invokeChannel("movies:tmdb-key-set", key),
  moviesWatchlistList: () => invokeChannel("movies:watchlist-list"),
  moviesWatchlistToggle: (input: IpcChannelMap["movies:watchlist-toggle"]["args"][0]) =>
    invokeChannel("movies:watchlist-toggle", input),
  moviesCinemas: (input: IpcChannelMap["movies:cinemas"]["args"][0]) =>
    invokeChannel("movies:cinemas", input),
  moviesCinemaShows: (input: IpcChannelMap["movies:cinema-shows"]["args"][0]) =>
    invokeChannel("movies:cinema-shows", input),
  moviesCinemaFilters: (input: IpcChannelMap["movies:cinema-filters"]["args"][0]) =>
    invokeChannel("movies:cinema-filters", input),
  onMoviesUpdated: (cb: Callback<MoviesPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as MoviesPayload);
    ipcRenderer.on("movies:updated", handler);
    return () => ipcRenderer.removeListener("movies:updated", handler);
  },

  // 演出票监控（票牛 + 摩天轮场次票价）
  concertsLoad: () => invokeChannel("concerts:load"),
  concertsRefresh: () => invokeChannel("concerts:refresh"),
  concertsAdd: (input: IpcChannelMap["concerts:add"]["args"][0]) =>
    invokeChannel("concerts:add", input),
  concertsRemove: (id: IpcChannelMap["concerts:remove"]["args"][0]) =>
    invokeChannel("concerts:remove", id),
  concertsTiers: (input: IpcChannelMap["concerts:tiers"]["args"][0]) =>
    invokeChannel("concerts:tiers", input),
  concertsSetWatchedTiers: (input: IpcChannelMap["concerts:setWatchedTiers"]["args"][0]) =>
    invokeChannel("concerts:setWatchedTiers", input),
  onConcertsUpdated: (cb: Callback<ConcertsPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as ConcertsPayload);
    ipcRenderer.on("concerts:updated", handler);
    return () => ipcRenderer.removeListener("concerts:updated", handler);
  },

  // IT之家新闻
  ithomeLoadNews: () => invokeChannel("ithome:load-news"),
  ithomeRefreshNews: (dateKey: IpcChannelMap["ithome:refresh-news"]["args"][0]) =>
    invokeChannel("ithome:refresh-news", dateKey),
  ithomeFetchDay: (dateKey: IpcChannelMap["ithome:fetch-day"]["args"][0]) =>
    invokeChannel("ithome:fetch-day", dateKey),
  ithomeFetchArticleBody: (payload: IthomeArticleIdPayload) =>
    invokeChannel("ithome:fetch-article-body", payload),
  ithomeSummarizeArticle: (payload: IthomeSummarizePayload) =>
    invokeChannel("ithome:summarize-article", payload),
  ithomeToggleFavorite: (payload: IthomeArticleIdPayload) =>
    invokeChannel("ithome:toggle-favorite", payload),
  ithomeMarkRead: (id: IpcChannelMap["ithome:mark-read"]["args"][0]) =>
    invokeChannel("ithome:mark-read", id),
  ithomeShareCard: (id: string) =>
    invokeChannel("ithome:share-card", { id }),

  // For share-card off-screen page to receive share-data event
  onShareData: (cb: Callback) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) => cb(data);
    ipcRenderer.on("share-data", handler);
    return () => ipcRenderer.removeListener("share-data", handler);
  },

  // Off-screen page 主动通知主进程:卡片已渲染完成,主进程可截图
  // 不依赖任何渲染端定时器/setTimeout/rAF(都被 hidden 窗口节流)
  // 通过 IPC 直接驱动主进程 readiness 解析,稳如老狗
  shareCardReady: () => ipcRenderer.send("share-card:ready"),

  // v2.10+ 基金管理 bridge 已随投资模块移除 (v3.4)

  // v2.11 提醒
  remindersList: () => invokeChannel("reminders:list"),
  remindersCreate: (input: IpcChannelMap["reminders:create"]["args"][0]) =>
    invokeChannel("reminders:create", input),
  remindersUpdate: (
    id: IpcChannelMap["reminders:update"]["args"][0]["id"],
    patch: IpcChannelMap["reminders:update"]["args"][0]["patch"],
  ) => invokeChannel("reminders:update", { id, patch }),
  remindersRemove: (id: IpcChannelMap["reminders:remove"]["args"][0]) =>
    invokeChannel("reminders:remove", id),
  remindersMarkDone: (id: IpcChannelMap["reminders:mark-done"]["args"][0]) =>
    invokeChannel("reminders:mark-done", id),
  remindersMarkDismissed: (
    id: IpcChannelMap["reminders:mark-dismissed"]["args"][0],
  ) => invokeChannel("reminders:mark-dismissed", id),
  onRemindersFired: (cb: Callback<ReminderFiredPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as ReminderFiredPayload);
    ipcRenderer.on("reminders:fired", handler);
    return () => ipcRenderer.removeListener("reminders:fired", handler);
  },
  onRemindersOpenModal: (cb: Callback<ReminderOpenModalPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as ReminderOpenModalPayload);
    ipcRenderer.on("reminders:open-modal", handler);
    return () => ipcRenderer.removeListener("reminders:open-modal", handler);
  },

  // v2.11 时间线
  recentList: () => invokeChannel("recent:list"),
  recentPush: (entry: IpcChannelMap["recent:push"]["args"][0]) =>
    invokeChannel("recent:push", entry),
  onRecentUpdated: (cb: Callback<RecentUpdatedPayload>) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) =>
      cb(data as RecentUpdatedPayload);
    ipcRenderer.on("recent:updated", handler);
    return () => ipcRenderer.removeListener("recent:updated", handler);
  },

  // v2.12 主进程未捕获错误兜底 (main:error)
  onMainError: (cb: Callback<MainErrorPayload>) =>
    subscribe("main:error", cb),

  // Win 窗口控件: titleBarStyle:'hidden' 隐藏 OS 三键, renderer 画按钮调这里.
  // mac 走 hiddenInset 自带三颗灯, 不调这里.
  windowMinimize: () => invokeChannel("window:minimize"),
  windowToggleMaximize: () => invokeChannel("window:toggle-maximize"),
  windowClose: () => invokeChannel("window:close"),

  // Phase C3: App rollback bridge (C3 功能已退役, 移除)
  // getVersionHistory / rollbackApp / deleteBackup / onVersionHistoryUpdated
  // / onVersionHistoryCountsUpdated IPC 已删除

  // P52: Pulse 自更新 (半自动档: 检测+下载+手动确认安装)
  selfUpdateGetState: () => invokeChannel("self-update:get-state"),
  selfUpdateCheck: () => invokeChannel("self-update:check"),
  selfUpdateInstall: () => invokeChannel("self-update:install"),
  onSelfUpdateState: (cb: Callback<SelfUpdateState>) =>
    subscribe("self-update:state", cb),

  // 选股分析 bridges 已随投资模块移除 (v3.4)

  // v2.49 Overview + Command Palette (T5/T18): IPC bridge
  versionsCommandSearch: (q: string) =>
    invokeChannel("versions:command-search", { q }),
  // v2.50 (T5): LibraryPage / PageHeader / OverviewEmptyState / CommandPalette
  // 兼容旧 renderer 调用, 实际仍复用唯一的 check-updates IPC 通道.
  versionsRunCheck: () => invokeChannel("check-updates"),

  // v2.80 GitHub 优秀项目收录
  // 第二个参数 token 透传给主进程，用于解除未登录 60 次/小时限流。
  githubFetch: (input: string, token: string = "") =>
    invokeChannel("github:fetch", { input, token }),
  aiParseReadme: (payload: AiReadmeParsePayload) =>
    invokeChannel("ai:parse-readme", payload),
  // Release 更新追踪：抓取某仓库 recent releases
  githubFetchRelease: (input: string, token: string = "") =>
    invokeChannel("github:fetch-release", { input, token }),

  // 密钥存储（v2.83 底层保留; v3.4 起面板移除）：GitHub token 加密存取
  vaultList: () => invokeChannel("vault:list"),
  vaultSet: (input: IpcChannelMap["vault:set"]["args"][0]) =>
    invokeChannel("vault:set", input),
  vaultDelete: (id: IpcChannelMap["vault:delete"]["args"][0]) =>
    invokeChannel("vault:delete", id),

  // AI 榜单排名模块 (v2.82): 白名单双通道
  getLeaderboard: (opts: IpcChannelMap["leaderboard:get"]["args"][0]) =>
    invokeChannel("leaderboard:get", opts || {}),
  refreshLeaderboard: (opts: IpcChannelMap["leaderboard:refresh"]["args"][0]) =>
    invokeChannel("leaderboard:refresh", opts || {}),
  rateBudget: () => invokeChannel("leaderboard:rate-budget"),
  // SWR 后台刷新完成推送 — renderer 收到后静默重取，无需手动点刷新
  onLeaderboardSourceUpdated: (cb: Callback<{ source: string }>) =>
    subscribe("leaderboard:source-updated", cb),
  // 2026-07-22: 工具栏「导出 CSV」→ 主进程 dialog.showSaveDialog + fs.writeFile
  exportLeaderboardCsv: (
    payload: IpcChannelMap["leaderboard:export-csv"]["args"][0],
  ) => invokeChannel("leaderboard:export-csv", payload),

  // 财经新闻 + 行情 (P0): 7 个主通道 + 2 个推送订阅
  financeRefreshNews: (opts: IpcChannelMap["finance:refresh-news"]["args"][0]) =>
    invokeChannel("finance:refresh-news", opts || {}),
  financeGetNews: (args: IpcChannelMap["finance:get-news"]["args"][0]) =>
    invokeChannel("finance:get-news", args || {}),
  // E2：各分类文章计数（含「全部」）
  financeGetCategories: () => invokeChannel("finance:categories"),
  financeGetArticle: (args: IpcChannelMap["finance:get-article"]["args"][0]) =>
    invokeChannel("finance:get-article", args),
  // 相关推荐（同标签优先 + 同分类补全），详情页列表为空时回退用
  financeGetRelated: (args: IpcChannelMap["finance:get-related"]["args"][0]) =>
    invokeChannel("finance:get-related", args),
  financeRefreshQuotes: (opts: IpcChannelMap["finance:refresh-quotes"]["args"][0]) =>
    invokeChannel("finance:refresh-quotes", opts || {}),
  financeGetQuotes: () => invokeChannel("finance:get-quotes"),
  financeToggleFavorite: (args: IpcChannelMap["finance:toggle-favorite"]["args"][0]) =>
    invokeChannel("finance:toggle-favorite", args),
  financeMarkRead: (args: IpcChannelMap["finance:mark-read"]["args"][0]) =>
    invokeChannel("finance:mark-read", args),
  // 财经新闻 AI 解读（结果缓存到 finance_ai.json）
  financeInterpret: (args: IpcChannelMap["finance:interpret"]["args"][0]) =>
    invokeChannel("finance:interpret", args),
  financeInterpretClear: (args: IpcChannelMap["finance:interpret-clear"]["args"][0]) =>
    invokeChannel("finance:interpret-clear", args),
  // P2：跨新闻聚合洞察
  financeAggregate: (args: IpcChannelMap["finance:aggregate"]["args"][0]) =>
    invokeChannel("finance:aggregate", args || {}),
  onFinanceNewsUpdated: (cb: Callback) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) => cb(data);
    ipcRenderer.on("finance:news-updated", handler);
    return () => ipcRenderer.removeListener("finance:news-updated", handler);
  },
  onFinanceQuotesUpdated: (cb: Callback) => {
    const handler = (_evt: IpcRendererEvent, data: unknown) => cb(data);
    ipcRenderer.on("finance:quotes-updated", handler);
    return () => ipcRenderer.removeListener("finance:quotes-updated", handler);
  },
} satisfies
  AppInfoApiContract &
  CoreEventsApiContract &
  ConfigStateApiContract &
  ConfigPortabilityApiContract &
  AiUsageApiContract &
  DiagnosticsApiContract &
  FinanceApiContract &
  IthomeApiContract &
  AiLeaderboardApiContract &
  WechatHotApiContract &
  RecentApiContract &
  RemindersApiContract &
  WatchlistApiContract &
  ReleaseNotesApiContract &
  ThemeControlApiContract &
  SelfUpdateApiContract &
  AiPromptsApiContract &
  SearchApiContract &
  AiTasksApiContract &
  AiSessionsApiContract &
  AiSharedConfigApiContract &
  AiAdviceApiContract &
  AiFeedbackApiContract &
  TokenBudgetApiContract &
  UpdateCheckApiContract &
  VersionsApiContract &
  NavigationPersistenceApiContract &
  UpgradeActionsApiContract &
  MutesApiContract &
  LastOpenedApiContract &
  WindowApiContract &
  OpenUrlApiContract &
  BulkUpgradeApiContract &
  GithubApiContract &
  VaultApiContract &
  DigestApiContract &
  Record<string, unknown>;

// Phase v1: Tray 菜单配置 (主面板内 modal)
// 独立 contextBridge, 不并入 `api` 因为 spec 把这个当作"用户偏好面板",
// 不属于业务 API 表面 (供未来 power user / 第三方接入复用).
export const pulse = {
  tray: {
    // 渲染端主动通知 main (目前 modal 走 main → renderer 的 open 信号,
    // 这里保留对称 API, 方便未来由 renderer 直接发起).
    openConfig: () => ipcRenderer.send("tray:open-config"),
    closeConfigModal: () => ipcRenderer.send("tray:close-config"),
    getPrefs: () => invokeChannel("tray:get-prefs"),
    savePrefs: (prefs: IpcChannelMap["tray:save-prefs"]["args"][0]) =>
      invokeChannel("tray:save-prefs", prefs),
    // main → renderer listener (返回 unsubscribe 函数, modal unmount 时清理).
    onOpenConfig: (cb: () => void) => {
      const handler = (_evt: IpcRendererEvent) => cb();
      ipcRenderer.on("tray:open-config", handler);
      return () => ipcRenderer.removeListener("tray:open-config", handler);
    },
    onCloseConfigModal: (cb: () => void) => {
      const handler = (_evt: IpcRendererEvent) => cb();
      ipcRenderer.on("tray:close-config", handler);
      return () => ipcRenderer.removeListener("tray:close-config", handler);
    },
  },
} satisfies { tray: PulseTrayApiContract } & Record<string, unknown>;

// 贵金属 (v2.20.0) 与 闲鱼嵌入 contextBridge 已随投资/闲鱼模块移除 (v3.4)

contextBridge.exposeInMainWorld("platformInfo", platformInfo);
contextBridge.exposeInMainWorld("api", api);
contextBridge.exposeInMainWorld("pulse", pulse);
