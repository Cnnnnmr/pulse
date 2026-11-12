/**
 * src/renderer/api.js
 *
 * window.api包装层。preload.js 通过 contextBridge暴露：
 * getConfig / checkUpdates / brewUpgrade /
 * getAppIcon / onCheckStarted / onCheckProgress / onStartCheck /
 * bulkUpgradeStart / bulkUpgradeCancel / onBulkUpgradeProgress / onBulkUpgradeDone
 * (Phase22 bulk upgrade 新增)
 * openUrl — universal "open URL in system browser" bridge (v2.24+).
 *
 * 这里包一层：
 * - 默认从 window.api 取值（生产路径）
 * - 测试时可注入 mock (overrides)
 * - 提供一个 clean trigger() helper 给 bootstrap 用
 */

import type {
  AiAdviceApiContract,
  AiFeedbackApiContract,
  AppInfoApiContract,
  GithubApiContract,
  MutesApiContract,
  LastOpenedApiContract,
  WindowApiContract,
  OpenUrlApiContract,
  BulkUpgradeApiContract,
  NavigationPersistenceApiContract,
  ConfigStateApiContract,
  UpgradeActionsApiContract,
  AiLeaderboardApiContract,
  AiPromptsApiContract,
  AiSessionsApiContract,
  AiSharedConfigApiContract,
  AiChatApiContract,
  AiTasksApiContract,
  AiUsageApiContract,
  ConfigPortabilityApiContract,
  DigestApiContract,
  DiagnosticsApiContract,
  UpgradeDiagnosticsApiContract,
  BriefingApiContract,
  CliPackagesApiContract,
  FinanceApiContract,
  RecentApiContract,
  ReleaseNotesApiContract,
  RemindersApiContract,
  SelfUpdateApiContract,
  SearchApiContract,
  TokenBudgetApiContract,
  ThemeControlApiContract,
  UpdateCheckApiContract,
  VersionsApiContract,
  WechatHotApiContract,
  MoviesApiContract,
  WatchlistApiContract,
  VaultApiContract,
} from "../shared/ipc-contracts";

const noop = () => Promise.resolve(undefined);

// 缺 IPC bridge 时在 dev 模式一次性 warn — 检查更新入口缺失时给出明确线索.
// 现在同一进程同一 key 只 warn 一次, 生产无副作用.
const IS_DEV =
  typeof process !== "undefined" &&
  process.env &&
  process.env.NODE_ENV !== "production";
const warnedMissing = new Set();

function pick(overrides: Record<string, any> | null | undefined, name: string): any {
  if (overrides && name in overrides) return overrides[name];
  if (typeof window !== "undefined" && window.api && (window.api as any)[name]) {
    return (window.api as any)[name];
  }
  if (IS_DEV && !warnedMissing.has(name)) {
    warnedMissing.add(name);
     
    console.warn(
      `[api] IPC bridge "${name}" missing — preload.js 未暴露或 window.api 未注入, ` +
        `fallback noop. 检查 preload.js contextBridge.exposeInMainWorld("api", { ... }).`,
    );
  }
  //兜底 (测试或非 Electron 环境)
  return noop;
}

export type RendererApi =
  AppInfoApiContract &
  AiAdviceApiContract &
  AiFeedbackApiContract &
  GithubApiContract &
  ConfigStateApiContract &
  UpgradeActionsApiContract &
  MutesApiContract &
  LastOpenedApiContract &
  WindowApiContract &
  OpenUrlApiContract &
  BulkUpgradeApiContract &
  NavigationPersistenceApiContract &
  AiUsageApiContract &
  ConfigPortabilityApiContract &
  DiagnosticsApiContract &
  FinanceApiContract &
  AiLeaderboardApiContract &
  WechatHotApiContract &
  MoviesApiContract &
  RecentApiContract &
  RemindersApiContract &
  WatchlistApiContract &
  ReleaseNotesApiContract &
  ThemeControlApiContract &
  SelfUpdateApiContract &
  AiPromptsApiContract &
  TokenBudgetApiContract &
  UpdateCheckApiContract &
  VersionsApiContract &
  AiTasksApiContract &
  AiSessionsApiContract &
  AiSharedConfigApiContract &
  AiChatApiContract &
  SearchApiContract &
  DigestApiContract &
  VaultApiContract &
  UpgradeDiagnosticsApiContract &
  BriefingApiContract &
  CliPackagesApiContract &
  Record<string, any>;

export function createApi(overrides: Record<string, any> = {}): RendererApi {
  return {
    getConfig: pick(overrides, "getConfig"),
    getCachedState: pick(overrides, "getCachedState"),
    appGetVersion: pick(overrides, "appGetVersion"),
    searchQuery: pick(overrides, "searchQuery"),
    searchUpsert: pick(overrides, "searchUpsert"),
    checkUpdates: pick(overrides, "checkUpdates"),
    cancelCheck: pick(overrides, "cancelCheck"),
    brewUpgrade: pick(overrides, "brewUpgrade"),
    getAppIcon: pick(overrides, "getAppIcon"),
    onCheckStarted: pick(overrides, "onCheckStarted"),
    onCheckProgress: pick(overrides, "onCheckProgress"),
    onCheckDetecting: pick(overrides, "onCheckDetecting"),
    onStartCheck: pick(overrides, "onStartCheck"),
    onAutoCheckFinished: pick(overrides, "onAutoCheckFinished"),
    onCheckFinished: pick(overrides, "onCheckFinished"),
    // Phase22: Bulk Upgrade
    bulkUpgradeStart: pick(overrides, "bulkUpgradeStart"),
    bulkUpgradeCancel: pick(overrides, "bulkUpgradeCancel"),
    onBulkUpgradeProgress: pick(overrides, "onBulkUpgradeProgress"),
    onBulkUpgradeDone: pick(overrides, "onBulkUpgradeDone"),
    // Phase27: Mutes (per-app静音)
    getMutes: pick(overrides, "getMutes"),
    setMute: pick(overrides, "setMute"),
    clearMute: pick(overrides, "clearMute"),
    // Phase29: Last-opened (per-app 最近打开)
    getLastOpened: pick(overrides, "getLastOpened"),
    refreshLastOpened: pick(overrides, "refreshLastOpened"),
    onLastOpenedUpdated: pick(overrides, "onLastOpenedUpdated"),
    // Phase A (App Categorization): active category tab
    getActiveCategory: pick(overrides, "getActiveCategory"),
    saveActiveCategory: pick(overrides, "saveActiveCategory"),
    // AI 任务总结 (重做版)
    listAiTasks: pick(overrides, "listAiTasks"),
    summarizeAiTasks: pick(overrides, "summarizeAiTasks"),
    onAiTaskSummaryUpdated: pick(overrides, "onAiTaskSummaryUpdated"),
    // 跳到原始 session
    openSession: pick(overrides, "openSession"),
    // Phase B6c (AI Sessions Settings)
    setAiKey: pick(overrides, "setAiKey"),
    clearAiKey: pick(overrides, "clearAiKey"),
    hasAiKey: pick(overrides, "hasAiKey"),
    aiHealthcheck: pick(overrides, "aiHealthcheck"),
    getAiSessionsConfig: pick(overrides, "getAiSessionsConfig"),
    saveAiSessionsConfig: pick(overrides, "saveAiSessionsConfig"),
    onAiSessionsConfigUpdated: pick(overrides, "onAiSessionsConfigUpdated"),
    getAiSharedConfig: pick(overrides, "getAiSharedConfig"),
    aiChat: pick(overrides, "aiChat"),
    aiChatCancel: pick(overrides, "aiChatCancel"),
    onAiChatDelta: pick(overrides, "onAiChatDelta"),
    onAiChatStatus: pick(overrides, "onAiChatStatus"),
    assistantScreenshot: pick(overrides, "assistantScreenshot"),
    assistantMemoryList: pick(overrides, "assistantMemoryList"),
    assistantMemoryRemove: pick(overrides, "assistantMemoryRemove"),
    assistantMemoryClear: pick(overrides, "assistantMemoryClear"),
    assistantMemoryAutoExtract: pick(overrides, "assistantMemoryAutoExtract"),
    // v2.10+ 基金管理 pick 已随投资模块移除 (v3.4)

    // v2.11 提醒
    remindersList: pick(overrides, "remindersList"),
    remindersCreate: pick(overrides, "remindersCreate"),
    remindersUpdate: pick(overrides, "remindersUpdate"),
    remindersRemove: pick(overrides, "remindersRemove"),
    remindersMarkDone: pick(overrides, "remindersMarkDone"),
    remindersMarkDismissed: pick(overrides, "remindersMarkDismissed"),
    onRemindersFired: pick(overrides, "onRemindersFired"),
    onRemindersOpenModal: pick(overrides, "onRemindersOpenModal"),
    // v2.11 时间线
    recentList: pick(overrides, "recentList"),
    recentPush: pick(overrides, "recentPush"),
    onRecentUpdated: pick(overrides, "onRecentUpdated"),
    // v2.12 主进程未捕获错误兜底
    onMainError: pick(overrides, "onMainError"),
    // Universal "open URL in system browser" bridge (validates http/https in main).
    openUrl: pick(overrides, "openUrl"),
    // 微博热搜 (v2.24.1, 原微信热搜 v2.24.0)
    wechatHotLoad: pick(overrides, "wechatHotLoad"),
    wechatHotRefresh: pick(overrides, "wechatHotRefresh"),
    wechatHotLoadRead: pick(overrides, "wechatHotLoadRead"),
    wechatHotMarkRead: pick(overrides, "wechatHotMarkRead"),
    onWechatHotUpdated: pick(overrides, "onWechatHotUpdated"),
    // 电影模块（热映 / 即将上映 / 详情）
    moviesLoad: pick(overrides, "moviesLoad"),
    moviesRefresh: pick(overrides, "moviesRefresh"),
    moviesDetail: pick(overrides, "moviesDetail"),
    moviesTmdbKeyGet: pick(overrides, "moviesTmdbKeyGet"),
    moviesTmdbKeySet: pick(overrides, "moviesTmdbKeySet"),
    moviesWatchlistList: pick(overrides, "moviesWatchlistList"),
    moviesWatchlistToggle: pick(overrides, "moviesWatchlistToggle"),
    moviesCinemas: pick(overrides, "moviesCinemas"),
    moviesCinemaShows: pick(overrides, "moviesCinemaShows"),
    moviesCinemaFilters: pick(overrides, "moviesCinemaFilters"),
    onMoviesUpdated: pick(overrides, "onMoviesUpdated"),
    // 演出票监控（票牛 + 摩天轮场次票价）
    concertsLoad: pick(overrides, "concertsLoad"),
    concertsRefresh: pick(overrides, "concertsRefresh"),
    concertsAdd: pick(overrides, "concertsAdd"),
    concertsRemove: pick(overrides, "concertsRemove"),
    concertsTiers: pick(overrides, "concertsTiers"),
    concertsSetWatchedTiers: pick(overrides, "concertsSetWatchedTiers"),
    onConcertsUpdated: pick(overrides, "onConcertsUpdated"),
    // v2.13 AI 用量 (Minimax coding plan)
    aiUsageGetCached: pick(overrides, "aiUsageGetCached"),
    aiUsageFetch: pick(overrides, "aiUsageFetch"),
    aiUsageAlertPrefsGet: pick(overrides, "aiUsageAlertPrefsGet"),
    aiUsageAlertPrefsSet: pick(overrides, "aiUsageAlertPrefsSet"),
    onAiUsageUpdated: pick(overrides, "onAiUsageUpdated"),
    onSidenavBadge: pick(overrides, "onSidenavBadge"),
    // Phase Q8: state.json corruption self-recovery banner
    onStateRecovered: pick(overrides, "onStateRecovered"),
    // Phase I5: daily digest
    digestFetchSections: pick(overrides, "digestFetchSections"),
    digestUpdateSettings: pick(overrides, "digestUpdateSettings"),
    onDigestOpen: pick(overrides, "onDigestOpen"),
    // Phase Q6: error aggregator
    errorFetchEntries: pick(overrides, "errorFetchEntries"),
    errorCopyAll: pick(overrides, "errorCopyAll"),
    errorExportZip: pick(overrides, "errorExportZip"),
    errorClearOld: pick(overrides, "errorClearOld"),
    // Phase Q1 v2: diagnostics drawer
    diagnosticsFetch: pick(overrides, "diagnosticsFetch"),
    diagnosticsFetchSamples: pick(overrides, "diagnosticsFetchSamples"),
    // C7 v2.35.0: 检测结果导出
    detectResultsExport: pick(overrides, "detectResultsExport"),
    // I2 v1: watchlist (pinned apps)
    watchlistList: pick(overrides, "watchlistList"),
    watchlistAdd: pick(overrides, "watchlistAdd"),
    watchlistRemove: pick(overrides, "watchlistRemove"),
    errorOpenFolder: pick(overrides, "errorOpenFolder"),
    errorReport: pick(overrides, "errorReport"),
    onErrorAppended: pick(overrides, "onErrorAppended"),
    // Win 窗口控件 (renderer 画的 min/max/close 按钮调这里).
    // 在 mac 上虽然也调, 但 renderer 这边只在 body.platform-win 渲染按钮,
    // 不会触达. 兜底函数保 noop 避免 undefined crash.
    windowMinimize: pick(overrides, "windowMinimize"),
    windowToggleMaximize: pick(overrides, "windowToggleMaximize"),
    windowClose: pick(overrides, "windowClose"),
    // P52: 自更新 (半自动档)
    selfUpdateGetState: pick(overrides, "selfUpdateGetState"),
    selfUpdateCheck: pick(overrides, "selfUpdateCheck"),
    selfUpdateInstall: pick(overrides, "selfUpdateInstall"),
    onSelfUpdateState: pick(overrides, "onSelfUpdateState"),
    // ON: release notes onboarding (nested, 跟 spec §3.4 + preload 一致).
    // preload 暴露 window.api.releaseNotes = { getCurrent, getVersion, markSeen },
    // 这里从 window.api.releaseNotes 整块取; 测试 overrides 时传 releaseNotes 子对象.
    releaseNotes: (overrides && overrides.releaseNotes) ||
      (typeof window !== "undefined" &&
        window.api &&
        window.api.releaseNotes) || {
        getCurrent: () => Promise.resolve(null),
        getVersion: () => Promise.resolve(null),
        markSeen: () => Promise.resolve({ ok: false, version: "" }),
      },
    // A7: AI prompt 模板化
    aiPromptsLoad: pick(overrides, "aiPromptsLoad"),
    aiPromptsSave: pick(overrides, "aiPromptsSave"),
    aiPromptsReset: pick(overrides, "aiPromptsReset"),
    upgradeAdviceFetch: pick(overrides, "upgradeAdviceFetch"),
    changelogRiskFetch: pick(overrides, "changelogRiskFetch"),
    changelogSummaryFetch: pick(overrides, "changelogSummaryFetch"),
    feedbackRecord: pick(overrides, "feedbackRecord"),
    feedbackExport: pick(overrides, "feedbackExport"),
    tokenBudgetGet: pick(overrides, "tokenBudgetGet"),
    tokenBudgetSet: pick(overrides, "tokenBudgetSet"),
    configExport: pick(overrides, "configExport"),
    configImportLoad: pick(overrides, "configImportLoad"),
    configImportApply: pick(overrides, "configImportApply"),
    onAiPromptsUpdated: pick(overrides, "onAiPromptsUpdated"),
    // v3.0 alpha: 升级路径诊断
    upgradeDiagnosticsFetch: pick(overrides, "upgradeDiagnosticsFetch"),
    // v3.0 alpha: 早报设置 + 预览
    briefingFetchConfig: pick(overrides, "briefingFetchConfig"),
    briefingSaveConfig: pick(overrides, "briefingSaveConfig"),
    briefingPreview: pick(overrides, "briefingPreview"),
    // v3.0 beta: snapshot + 导出
    briefingSnapshotFetch: pick(overrides, "briefingSnapshotFetch"),
    briefingExport: pick(overrides, "briefingExport"),
    briefingShowInFolder: pick(overrides, "briefingShowInFolder"),
    // v3.1: GitHub 收录 release 检查结果 → 早报
    briefingIngestGithubReleases: pick(overrides, "briefingIngestGithubReleases"),
    // v3.2: CLI 包 (npm/pip/brew) 版本监控
    cliPackagesFetch: pick(overrides, "cliPackagesFetch"),
    cliPackagesRefresh: pick(overrides, "cliPackagesRefresh"),
    cliPackagesToggleIgnore: pick(overrides, "cliPackagesToggleIgnore"),
    // 选股分析 picks 已随投资模块移除 (v3.4)
    // Cmd+K command palette 全局搜索
    versionsCommandSearch: pick(overrides, "versionsCommandSearch"),
    // v2.50 (T5): 旧 renderer 兼容别名, 实际 preload 复用 check-updates 通道
    versionsRunCheck: pick(overrides, "versionsRunCheck"),
    // v2.80 GitHub 优秀项目收录
    githubFetch: pick(overrides, "githubFetch"),
    aiParseReadme: pick(overrides, "aiParseReadme"),
  // Release 更新追踪：抓取某仓库 recent releases
  githubFetchRelease: pick(overrides, "githubFetchRelease"),
  // 密钥存储（v2.83 底层保留; v3.4 起面板移除）：GitHub token 加密存取
  vaultList: pick(overrides, "vaultList"),
  vaultSet: pick(overrides, "vaultSet"),
  vaultDelete: pick(overrides, "vaultDelete"),
  // P-N: 上次停留的 nav
  getLastActiveNav: pick(overrides, "getLastActiveNav"),
  saveLastActiveNav: pick(overrides, "saveLastActiveNav"),
    // P10: 主题
    themeGet: pick(overrides, "themeGet"),
    themeSet: pick(overrides, "themeSet"),
    onThemeChanged: pick(overrides, "onThemeChanged"),
  // AI 榜单排名模块 (v2.82): 仅两个白名单通道
  getLeaderboard: pick(overrides, "getLeaderboard"),
  refreshLeaderboard: pick(overrides, "refreshLeaderboard"),
  rateBudget: pick(overrides, "rateBudget"),
  onLeaderboardSourceUpdated: pick(overrides, "onLeaderboardSourceUpdated"),
  // 2026-07-22: 工具栏「导出 CSV」
  exportLeaderboardCsv: pick(overrides, "exportLeaderboardCsv"),
  // 财经新闻 + 行情 (P0): 7 个主通道 + 2 个推送订阅
  financeRefreshNews: pick(overrides, "financeRefreshNews"),
  financeGetNews: pick(overrides, "financeGetNews"),
  financeGetCategories: pick(overrides, "financeGetCategories"),
  financeGetArticle: pick(overrides, "financeGetArticle"),
  financeGetRelated: pick(overrides, "financeGetRelated"),
  financeRefreshQuotes: pick(overrides, "financeRefreshQuotes"),
  financeGetQuotes: pick(overrides, "financeGetQuotes"),
  financeToggleFavorite: pick(overrides, "financeToggleFavorite"),
  financeMarkRead: pick(overrides, "financeMarkRead"),
  financeInterpret: pick(overrides, "financeInterpret"),
  financeInterpretClear: pick(overrides, "financeInterpretClear"),
  financeAggregate: pick(overrides, "financeAggregate"),
  onFinanceNewsUpdated: pick(overrides, "onFinanceNewsUpdated"),
  onFinanceQuotesUpdated: pick(overrides, "onFinanceQuotesUpdated"),
  };
}

/** 默认实例：绑定到 window.api (生产) */
export const api = createApi();
