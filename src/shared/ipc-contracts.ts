/**
 * Typed IPC boundary for the domains that already have stable renderer/main
 * contracts. Runtime channel strings remain in preload/main for now; this
 * file makes their argument, response, and event shapes one shared surface.
 */

import type { FinArticle } from "./finance-types";
import type {
  MetricsSample,
  MetricsSummary,
  StartupSnapshot,
} from "./electron/diagnostics-adapter";
import type { Callback, Unsubscribe } from "./preload-types";

export interface IpcFailure {
  ok: false;
  reason?: string;
  error?: string;
  message?: string;
}

export interface SidenavBadgePayload {
  key: string;
  count: number;
}

export type StateRecoveryReason = "parse_failed" | "schema_failed" | string;

export interface StateRecoveredPayload {
  path: string;
  backup: string | null;
  backupFailed: boolean;
  reason: StateRecoveryReason;
  errors: string[];
  ts: number;
}

export interface MainErrorPayload {
  kind: string;
  message: string;
  name: string;
  ts: number;
  [key: string]: unknown;
}

/** Common main → renderer event bridges; every subscription is disposable. */
export interface CoreEventsApiContract {
  onCheckProgress(cb: Callback<CheckProgressPayload>): Unsubscribe;
  onCheckStarted(cb: Callback<CheckStartedPayload>): Unsubscribe;
  onCheckDetecting(cb: Callback<CheckDetectingPayload>): Unsubscribe;
  onStartCheck(cb: () => void): Unsubscribe;
  onAutoCheckFinished(cb: Callback<CheckFinishedPayload>): Unsubscribe;
  onCheckFinished(cb: Callback<CheckFinishedPayload>): Unsubscribe;
  onTrayFocus(cb: Callback<TrayFocusPayload>): Unsubscribe;
  onBulkUpgradeProgress(cb: Callback<BulkUpgradeProgressPayload>): Unsubscribe;
  onBulkUpgradeDone(cb: Callback<BulkUpgradeSummary>): Unsubscribe;
  onLastOpenedUpdated(cb: Callback<LastOpenedUpdatedPayload>): Unsubscribe;
  onAiTaskSummaryUpdated(cb: Callback<AiTaskSummaryUpdatedPayload>): Unsubscribe;
  onAiSessionsConfigUpdated(cb: Callback<AiSessionsConfigUpdatedPayload>): Unsubscribe;
  onSidenavBadge(cb: Callback<SidenavBadgePayload>): Unsubscribe;
  onStateRecovered(cb: Callback<StateRecoveredPayload>): Unsubscribe;
  onDigestOpen(cb: Callback<DigestOpenPayload>): Unsubscribe;
  onMainError(cb: Callback<MainErrorPayload>): Unsubscribe;
}

export interface ErrorEntry {
  id: string;
  ts: number;
  source: string;
  level: string;
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ErrorStats {
  total: number;
  byLevel: Record<string, number>;
  skipped: number;
}

export interface ErrorQueryOptions {
  since?: number;
  limit?: number;
  level?: string;
}

export interface ErrorEntriesResponse {
  ok: boolean;
  entries: ErrorEntry[];
  stats: ErrorStats;
  reason?: string;
  error?: string;
}

export interface ErrorCopyResponse {
  ok: boolean;
  text: string;
  reason?: string;
  error?: string;
}

export interface ErrorExportResponse {
  ok: boolean;
  path?: string;
  sizeBytes?: number;
  fileCount?: number;
  reason?: string;
  error?: string;
}

export interface ErrorClearResponse {
  ok: boolean;
  removed?: number;
  reason?: string;
  error?: string;
}

export interface ErrorBasicResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface ErrorReportEntry {
  level?: string;
  message?: string;
  stack?: string;
  context?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ErrorReportResponse {
  ok: boolean;
  id?: string;
  reason?: string;
  error?: string;
}

export interface ErrorAppendedPayload {
  id: string;
  ts: number;
  level: string;
  source: string;
}

export interface DiagnosticsFetchOptions {
  sinceMs?: number;
  topN?: number;
}

export interface DiagnosticsTopFailure {
  source: string;
  message: string;
  count: number;
  firstTs: number;
  lastTs: number;
}

export interface DiagnosticsFetchResponse {
  ok: boolean;
  startup?: StartupSnapshot | null;
  metrics?: MetricsSummary;
  topFailures?: DiagnosticsTopFailure[];
  stats?: ErrorStats;
  sinceMs?: number;
  reason?: string;
  error?: string;
}

export interface DiagnosticsSamplesResponse {
  ok: boolean;
  samples?: MetricsSample[];
  reason?: string;
  error?: string;
}

export interface DiagnosticsApiContract {
  errorFetchEntries(opts: ErrorQueryOptions): Promise<ErrorEntriesResponse>;
  errorCopyAll(): Promise<ErrorCopyResponse>;
  errorExportZip(opts?: Record<string, unknown>): Promise<ErrorExportResponse>;
  errorClearOld(opts?: Record<string, unknown>): Promise<ErrorClearResponse>;
  diagnosticsFetch(opts: DiagnosticsFetchOptions): Promise<DiagnosticsFetchResponse>;
  diagnosticsFetchSamples(): Promise<DiagnosticsSamplesResponse>;
  errorOpenFolder(): Promise<ErrorBasicResponse>;
  errorReport(entry: ErrorReportEntry): Promise<ErrorReportResponse>;
  onErrorAppended(cb: Callback<ErrorAppendedPayload>): Unsubscribe;
}

// v3.0 alpha: 升级路径诊断
import type {
  UpgradeDiagnosticsResponse,
  UpgradeStats,
  UpgradeRow,
} from "./upgrades-types";

// v3.0 alpha: 早报 (briefing) 类型
import type {
  DailyDigestConfig,
  DigestConfigResponse,
  DigestPreviewResponse,
  BriefingSnapshot,
} from "./digest-types";

export interface UpgradeDiagnosticsApiContract {
  upgradeDiagnosticsFetch(): Promise<UpgradeDiagnosticsResponse>;
}

export interface GithubReleaseDigestItem {
  name: string;
  owner: string;
  repo: string;
  latest_version: string;
  published_at?: number;
}

export interface GithubReleasesIngestResponse {
  ok: boolean;
  count?: number;
  reason?: string;
  error?: string;
}

export interface BriefingApiContract {
  briefingFetchConfig(): Promise<DigestConfigResponse>;
  briefingSaveConfig(
    patch: Partial<DailyDigestConfig>,
  ): Promise<DigestConfigResponse>;
  briefingPreview(): Promise<DigestPreviewResponse>;
  briefingSnapshotFetch(): Promise<BriefingSnapshotResponse>;
  briefingExport(opts?: { regenerate?: boolean }): Promise<BriefingExportResponse>;
  briefingShowInFolder(opts: { path: string }): Promise<BriefingShowInFolderResponse>;
  briefingIngestGithubReleases(
    items: GithubReleaseDigestItem[],
  ): Promise<GithubReleasesIngestResponse>;
}

export type BriefingSnapshotResponse = {
  ok: boolean;
  snapshot?: BriefingSnapshot | null;
  reason?: string;
  error?: string;
};

export type BriefingExportResponse = {
  ok: boolean;
  path?: string;
  filename?: string;
  snapshot?: BriefingSnapshot;
  reason?: string;
  error?: string;
};

export type BriefingShowInFolderResponse = {
  ok: boolean;
  reason?: string;
  error?: string;
};

export type { UpgradeDiagnosticsResponse, UpgradeStats, UpgradeRow };
export type {
  DailyDigestConfig,
  DigestConfigResponse,
  DigestPreviewResponse,
  BriefingSnapshot,
};

export type SelfUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "error";

export interface SelfUpdateState {
  status: SelfUpdateStatus;
  available: boolean;
  version: string | null;
  releaseNotes: string | null;
  downloadPercent: number;
  readyToInstall: boolean;
  error: string | null;
  lastCheckedAt: number | null;
}

export interface SelfUpdateGetStateSuccess {
  ok: true;
  state: SelfUpdateState;
}

export interface SelfUpdateGetStateFailure extends IpcFailure {
  ok: false;
}

export type SelfUpdateGetStateResponse =
  | SelfUpdateGetStateSuccess
  | SelfUpdateGetStateFailure;

export interface SelfUpdateActionSuccess {
  ok: true;
}

export interface SelfUpdateActionFailure extends IpcFailure {
  ok: false;
}

export type SelfUpdateActionResponse =
  | SelfUpdateActionSuccess
  | SelfUpdateActionFailure;

export interface SelfUpdateApiContract {
  selfUpdateGetState(): Promise<SelfUpdateGetStateResponse>;
  selfUpdateCheck(): Promise<SelfUpdateActionResponse>;
  selfUpdateInstall(): Promise<SelfUpdateActionResponse>;
  onSelfUpdateState(cb: Callback<SelfUpdateState>): Unsubscribe;
}

export interface AppInfoApiContract {
  appGetVersion(): Promise<string>;
}

export interface AiPromptValue {
  system: string;
  rules: string;
  fewShot: string;
  isDefault: boolean;
}

export type AiPromptsLoadResponse = Record<string, AiPromptValue>;

export interface AiPromptDraft {
  system?: string;
  rules?: string;
  fewShot?: string;
}

export type AiPromptsSavePayload = Record<string, AiPromptDraft>;

export interface AiPromptsSaveResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface AiPromptsResetResponse {
  ok: boolean;
  key?: string;
  reason?: string;
  error?: string;
}

export interface AiPromptsApiContract {
  aiPromptsLoad(): Promise<AiPromptsLoadResponse>;
  aiPromptsSave(payload: AiPromptsSavePayload): Promise<AiPromptsSaveResponse>;
  aiPromptsReset(key: string): Promise<AiPromptsResetResponse>;
  onAiPromptsUpdated(cb: () => void): Unsubscribe;
}

export type SearchSource = "news" | "ai-task" | "reminder" | "app";

export type SearchCounts = Record<SearchSource, number>;

export interface SearchDocument {
  id: string;
  source: string;
  nativeId: string;
  title: string;
  snippet?: string;
  searchText?: string;
  payload?: Record<string, unknown>;
}

export interface SearchResult extends SearchDocument {
  matchedSnippet: string;
}

export interface SearchQueryResponse {
  results: SearchResult[];
  counts: SearchCounts;
}

export interface SearchApiContract {
  searchQuery(q: string, source?: string | null): Promise<SearchQueryResponse>;
  searchUpsert(doc: SearchDocument): Promise<void>;
}

export interface AiTaskSummary {
  title: string;
  userGoal: string;
  outcome: string;
  provider: string | null;
  model: string | null;
  generatedAt: number;
  stale: boolean;
}

export interface AiTask {
  taskKey: string;
  sessionId: string;
  appName: string;
  title: string;
  project: string;
  startedAt: number;
  endedAt: number;
  msgCount: number;
  jumpTarget: string | null;
  contentHash: string;
  summary: AiTaskSummary | null;
}

export interface AiTaskSourceStat {
  appName: string;
  installed: boolean;
  metaCount: number;
  matchedCount: number;
}

export interface AiTasksListOptions {
  dateKey?: string;
}

export interface AiTasksListSuccess {
  ok: true;
  dateKey: string;
  collectedAt: number;
  tasks: AiTask[];
  sourceStats: AiTaskSourceStat[];
}

export interface AiTasksListFailure extends IpcFailure {
  ok: false;
  tasks?: AiTask[];
  sourceStats?: AiTaskSourceStat[];
}

export type AiTasksListResponse = AiTasksListSuccess | AiTasksListFailure;

export interface AiTasksSummarizeOptions {
  dateKey?: string;
  taskKeys: string[];
}

export interface AiTaskSummaryFailure {
  taskKey: string | null;
  message: string;
}

export interface AiTasksSummarizeResponse {
  ok: boolean;
  dateKey?: string;
  results?: AiTask[];
  failures?: AiTaskSummaryFailure[];
  reason?: string;
  error?: string;
}

export type AiTaskSummaryUpdatedPayload =
  | { dateKey: string; taskKey: string; ok: true; task: AiTask }
  | { dateKey: string; taskKey: string; ok: false; error: string };

export interface AiTasksApiContract {
  listAiTasks(opts?: AiTasksListOptions): Promise<AiTasksListResponse>;
  summarizeAiTasks(
    opts: AiTasksSummarizeOptions,
  ): Promise<AiTasksSummarizeResponse>;
  onAiTaskSummaryUpdated(cb: Callback<AiTaskSummaryUpdatedPayload>): Unsubscribe;
}

export interface AiSessionsCloudConfig {
  providerId?: string;
  model?: string;
  baseUrl?: string;
  [key: string]: unknown;
}

export interface AiSessionsConfig {
  enabled?: boolean;
  provider?: string;
  cloud?: AiSessionsCloudConfig | null;
  locale?: string;
  /** 助手轻量模型覆盖（全局） */
  assistantFastModel?: string;
  /** 长会话裁剪时用 LLM 压缩更早历史（默认开启） */
  assistantLlmHistorySummary?: boolean;
  /** 助手会话自定义模型候选列表 */
  assistantModelPresets?: string[];
  /** LLM 调用超时 (ms, 10000..300000, 默认 120000) */
  llmTimeoutMs?: number;
  [key: string]: unknown;
}

export interface AiSessionOpenSuccess {
  ok: true;
  mode: "external" | "openPath";
}

export interface AiSessionOpenFailure extends IpcFailure {
  ok: false;
}

export type AiSessionOpenResponse = AiSessionOpenSuccess | AiSessionOpenFailure;

export interface AiKeySetResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface AiKeyClearResponse {
  ok: boolean;
  cleared?: boolean;
  reason?: string;
  error?: string;
}

export interface AiKeyStatus {
  hasKey: boolean;
  available: boolean;
  decryptOk?: boolean;
}

export interface AiKeyStatusSuccess {
  ok: true;
  hasKey: boolean;
  available: boolean;
  decryptOk?: boolean;
}

export interface AiKeyStatusFailure extends IpcFailure {
  ok: false;
  hasKey: false;
  available: false;
}

export type AiKeyStatusResponse = AiKeyStatusSuccess | AiKeyStatusFailure;

export interface AiHealthcheckOptions {
  providerId?: string;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface AiHealthcheckResponse {
  ok: boolean;
  error?: string;
  latencyMs?: number;
  status?: number;
  [key: string]: unknown;
}

/** v3.7: 拉取 provider 最新模型列表 (GET /models) */
export interface AiListModelsOptions {
  providerId?: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface AiListModelsResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  models?: string[];
  error?: string;
  status?: number;
}

export interface AiSessionsConfigResponse {
  ok: boolean;
  config?: AiSessionsConfig | null;
  reason?: string;
  error?: string;
}

export interface AiSessionsConfigUpdatedPayload {
  config: AiSessionsConfig | null;
}

export interface AiLlmBreakerInfo {
  providerId: string;
  state: "closed" | "open" | "half-open";
  openedAt: number | null;
  /** open 期 → 预计恢复时间 (epoch ms); closed → null */
  openUntilMs: number | null;
}

export interface AiSharedConfigResponse {
  ok: boolean;
  config?: AiSessionsConfig | null;
  ready: boolean;
  reason: string | null;
  providerId: string | null;
  model: string | null;
  error?: string;
  /** #10 熔断状态 (closed 时也返回; null = 无 provider) */
  breaker?: AiLlmBreakerInfo | null;
  /** #9 今日累计 token 用量 (state.json tokenSpend[today]) */
  todayTokens?: number;
}

export interface AiChatToolCardItem {
  label: string;
  meta?: string;
  action?: AiChatAction;
}

export interface AiChatToolCard {
  tool: string;
  summary: string;
  items?: AiChatToolCardItem[];
}

export interface AiChatSystemItem {
  text: string;
  action?: AiChatAction;
  /** 无 action 时作为用户消息发送 */
  message?: string;
}

export interface AiChatImageAttachment {
  /** data:image/png;base64,... (截图/图片原始 dataURL) */
  dataUrl: string;
  /** 持久化后只保留占位标记，不保存图片数据。 */
  expired?: boolean;
}

export interface AiChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
  toolCards?: AiChatToolCard[];
  /** 附加图片 (仅当前会话内存态; 线程持久化时剥离) */
  attachments?: AiChatImageAttachment[];
  /** 消息创建时间（本地 ms） */
  ts?: number;
  /** 用户对助手回复的评价（本地持久化） */
  feedback?: "up" | "down";
  /**
   * 点踩原因（仅 `feedback === "down"` 时有值）。
   * 把二值反馈变成可用于迭代 prompt 的结构化信号：知道「该调工具没调」
   * 就能直接补 CORE_RULES，而只知道「踩了」无从下手。
   */
  feedbackReason?: "wrong" | "no_tool" | "off_topic" | "verbose";
  /** system 消息附带的跳转/查询操作（底部主操作） */
  systemAction?: AiChatAction;
  /** system 消息内逐条可点项 */
  systemItems?: AiChatSystemItem[];
}

export interface AiChatAction {
  tool: string;
  params: Record<string, unknown>;
}

export interface AiChatToolResult {
  tool: string;
  summary: string;
  items?: AiChatToolCardItem[];
}

export interface AiChatOptions {
  messages: AiChatMessage[];
  stream?: boolean;
  /** 会话级模型覆盖（轻量模型等） */
  model?: string;
  context?: {
    activeNav?: string;
    route?: string;
    pageSnapshot?: string;
    pageData?: Record<string, unknown>;
  };
}

export interface AiChatStreamDeltaPayload {
  delta: string;
}

export interface AiChatStreamStatusPayload {
  status: string;
}

export interface AiChatResponse {
  ok: boolean;
  text?: string;
  reason?: string;
  error?: string;
  actions?: AiChatAction[];
  toolResults?: AiChatToolResult[];
}

export interface AiChatApiContract {
  aiChat(opts: AiChatOptions): Promise<AiChatResponse>;
  aiChatCancel(): Promise<{ ok: boolean }>;
  onAiChatDelta(cb: (payload: AiChatStreamDeltaPayload) => void): () => void;
  onAiChatStatus(cb: (payload: AiChatStreamStatusPayload) => void): () => void;
  /** 抓取当前窗口截图 (dataURL), 供消息附加图片 */
  assistantScreenshot(): Promise<{ ok: boolean; dataUrl?: string; reason?: string }>;
  /** 长期记忆管理 (设置页) */
  assistantMemoryList(): Promise<{
    ok: boolean;
    items?: Array<{ id: string; text: string; createdAt: number }>;
    reason?: string;
  }>;
  assistantMemoryRemove(payload: {
    id?: string;
    query?: string;
    index?: number;
  }): Promise<{ ok: boolean; removed?: boolean; reason?: string }>;
  assistantMemoryClear(): Promise<{ ok: boolean; reason?: string }>;
  assistantMemoryAutoExtract(payload: {
    messages: Array<{ role?: string; content?: string }>;
  }): Promise<{
    ok: boolean;
    added?: number;
    facts?: string[];
    reason?: string;
    error?: string;
  }>;
}

export interface AiSessionsApiContract {
  openSession(target: string): Promise<AiSessionOpenResponse>;
  setAiKey(providerId: string, apiKey: string): Promise<AiKeySetResponse>;
  clearAiKey(providerId: string): Promise<AiKeyClearResponse>;
  hasAiKey(providerId: string): Promise<AiKeyStatusResponse>;
  aiHealthcheck(opts: AiHealthcheckOptions): Promise<AiHealthcheckResponse>;
  aiListModels(opts: AiListModelsOptions): Promise<AiListModelsResponse>;
  getAiSessionsConfig(): Promise<AiSessionsConfigResponse>;
  saveAiSessionsConfig(
    config: AiSessionsConfig | null,
  ): Promise<AiSessionsConfigResponse>;
  onAiSessionsConfigUpdated(
    cb: Callback<AiSessionsConfigUpdatedPayload>,
  ): Unsubscribe;
}

export interface AiSharedConfigApiContract {
  getAiSharedConfig(): Promise<AiSharedConfigResponse>;
}

export type AiFeedbackFeature = "advice" | "summary" | string;
export type AiFeedbackVote = "up" | "down";
export type AiFeedbackImplicit = "upgraded" | "snoozed" | "refreshed" | string;

export interface AiFeedbackSample {
  id: string;
  feature: AiFeedbackFeature;
  appName: string;
  version: string | null;
  rec: string | null;
  confidence: string | null;
  vote: AiFeedbackVote | null;
  implicit: AiFeedbackImplicit | null;
  ts: number;
}

export interface AiFeedbackRecordPayload {
  feature: AiFeedbackFeature;
  appName: string;
  version?: string;
  rec?: string;
  confidence?: string;
  vote?: AiFeedbackVote;
  implicit?: AiFeedbackImplicit;
  ts: number;
}

export interface AiFeedbackRecordResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface AiFeedbackExportResponse {
  ok: boolean;
  samples?: AiFeedbackSample[];
  reason?: string;
  error?: string;
}

export interface AiFeedbackApiContract {
  feedbackRecord(
    payload: AiFeedbackRecordPayload,
  ): Promise<AiFeedbackRecordResponse>;
  feedbackExport(): Promise<AiFeedbackExportResponse>;
}

export type TokenBudgetMode = "warn" | "block";

export interface TokenBudgetConfig {
  dailyLimit: number;
  mode: TokenBudgetMode;
}

export interface TokenBudgetGetResponse {
  ok: boolean;
  config?: TokenBudgetConfig;
  todaySpend?: number;
  reason?: string;
  error?: string;
}

export interface TokenBudgetSetResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface TokenBudgetApiContract {
  tokenBudgetGet(): Promise<TokenBudgetGetResponse>;
  tokenBudgetSet(config: TokenBudgetConfig): Promise<TokenBudgetSetResponse>;
}

export interface AiUpgradeAdviceOptions {
  appName: string;
  force?: boolean;
}

export type AiUpgradeRecommendation = "upgrade" | "wait" | "skip";
export type AiAdviceConfidence = "high" | "medium" | "low";

export interface AiUpgradeAdviceResponse {
  ok: boolean;
  cached?: boolean;
  appName?: string;
  cacheKey?: string;
  latestVersion?: string;
  contentHash?: string;
  generatedAt?: number;
  recommendation?: AiUpgradeRecommendation;
  confidence?: AiAdviceConfidence;
  summary?: string;
  reasons?: string[];
  reason?: string;
  error?: string;
}

export interface AiChangelogSummaryOptions {
  appName: string;
  force?: boolean;
}

export interface AiChangelogSummaryResponse {
  ok: boolean;
  cached?: boolean;
  appName?: string;
  cacheKey?: string;
  latestVersion?: string;
  contentHash?: string;
  generatedAt?: number;
  oneLiner?: string;
  highlights?: string[];
  reason?: string;
  error?: string;
}

export interface AiAdviceApiContract {
  upgradeAdviceFetch(
    opts: AiUpgradeAdviceOptions,
  ): Promise<AiUpgradeAdviceResponse>;
  changelogSummaryFetch(
    opts: AiChangelogSummaryOptions,
  ): Promise<AiChangelogSummaryResponse>;
  changelogRiskFetch(
    opts: AiChangelogRiskOptions,
  ): Promise<AiChangelogRiskResponse>;
}

export type ChangelogRiskLevel =
  | "security"
  | "breaking"
  | "mixed"
  | "feature"
  | "bugfix"
  | "unknown";

export interface AiChangelogRiskOptions {
  appName?: string;
  force?: boolean;
  statePath?: string;
}

export interface AiChangelogRiskResponse {
  ok: boolean;
  appName?: string;
  latestVersion?: string;
  risk?: ChangelogRiskLevel;
  score?: number;
  tags?: string[];
  oneLiner?: string;
  generatedAt?: number;
  cached?: boolean;
  reason?: string;
  error?: string;
  raw?: string;
}

export interface AppUpdateResult {
  name: string;
  status?: string;
  has_update?: boolean;
  installed_version?: string | null;
  latest_version?: string | null;
  source?: string;
  note?: string;
  bundle?: string;
  brew_cask?: string;
  [key: string]: unknown;
}

export interface CheckStartedPayload {
  count: number;
  appNames: string[];
  ts: number;
  jobId?: string;
}

export interface CheckProgressPayload extends AppUpdateResult {
  task?: string;
  _sessionId?: string;
  ts?: number;
}

export interface CheckDetectingPayload {
  name: string;
  _sessionId?: string;
  [key: string]: unknown;
}

export interface CheckFinishedPayload {
  count: number;
  ts: number;
  stale: string[];
  freshestTs: number;
  jobId?: string;
  cancelled?: boolean;
}

export interface TrayFocusPayload {
  tab: string;
  rowName?: string;
  action?: "upgrade" | string;
}

export interface BrewUpgradeResponse {
  success: boolean;
  output?: string;
  error?: string;
  [key: string]: unknown;
}

export interface AppIconSuccess {
  dataUrl: string;
}

export interface AppIconFailure {
  error: "not_found" | "invalid" | "threw" | string;
}

export type AppIconResponse = AppIconSuccess | AppIconFailure;

export interface UpgradeActionsApiContract {
  brewUpgrade(cask: string): Promise<BrewUpgradeResponse>;
  getAppIcon(bundlePath: string): Promise<AppIconResponse>;
}

export interface CheckAlreadyRunningResponse {
  started: false;
  reason?: string;
  error?: string;
}

export interface CheckCancelResponse {
  ok: boolean;
  jobId?: string;
  queued?: number;
  running?: number;
  reason?: string;
}

export type CheckUpdatesResponse =
  | AppUpdateResult[]
  | CheckAlreadyRunningResponse;

export interface UpdateCheckApiContract {
  checkUpdates(): Promise<CheckUpdatesResponse>;
  cancelCheck(jobId?: string): Promise<CheckCancelResponse>;
  versionsRunCheck(): Promise<CheckUpdatesResponse>;
}

export interface CommandSearchPayload {
  q?: string;
}

export type CommandSearchResultKind = "action" | "view";

export interface CommandSearchResult {
  id: string;
  label: string;
  kind: CommandSearchResultKind;
}

export interface CommandSearchResponse {
  ok: boolean;
  results: CommandSearchResult[];
  reason?: string;
  error?: string;
}

export interface VersionsApiContract {
  versionsCommandSearch(q: string): Promise<CommandSearchResponse>;
}

export interface GithubRequestPayload {
  input: string;
  token?: string;
}

export interface GithubProjectMeta {
  name: string;
  description: string;
  stars: number;
  language: string;
  homepage: string;
  htmlUrl: string;
  defaultBranch: string;
  license: string;
  topics: string[];
}

export interface GithubFetchSuccess {
  ok: true;
  owner: string;
  repo: string;
  meta: GithubProjectMeta;
  readme: string;
}

export interface GithubFetchFailure extends IpcFailure {
  ok: false;
  status?: number;
  permanent?: boolean;
}

export type GithubFetchResponse = GithubFetchSuccess | GithubFetchFailure;

export interface GithubRelease {
  version: string;
  tagName: string;
  publishedAt: number;
  notesUrl: string;
  body: string;
}

export interface GithubReleaseSuccess {
  ok: true;
  release: GithubRelease | null;
  releases: GithubRelease[];
}

export interface GithubReleaseFailure extends IpcFailure {
  ok: false;
  status?: number;
  permanent?: boolean;
  retryAfter?: number;
  rateLimitRemaining?: number;
  detail?: string;
}

export type GithubReleaseResponse = GithubReleaseSuccess | GithubReleaseFailure;

export interface AiReadmeParsePayload {
  projectName: string;
  description?: string;
  readme: string;
}

export interface AiReadmeParseResult {
  summary: string;
  usage: string;
  features: string[];
  scenarios: string[];
  tags: string[];
}

export interface AiReadmeParseSuccess {
  ok: true;
  result: AiReadmeParseResult;
}

export interface AiReadmeParseFailure extends IpcFailure {
  ok: false;
}

export type AiReadmeParseResponse =
  | AiReadmeParseSuccess
  | AiReadmeParseFailure;

export interface GithubApiContract {
  githubFetch(input: string, token?: string): Promise<GithubFetchResponse>;
  githubFetchRelease(
    input: string,
    token?: string,
  ): Promise<GithubReleaseResponse>;
  aiParseReadme(
    payload: AiReadmeParsePayload,
  ): Promise<AiReadmeParseResponse>;
}

export interface MuteEntry {
  until: number;
  reason: string;
}

export type MutesMap = Record<string, MuteEntry>;

export interface MutesResponse {
  mutes: MutesMap;
}

export interface MuteMutationResponse extends MutesResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface MutesApiContract {
  getMutes(): Promise<MutesResponse>;
  setMute(name: string, durationSec: number): Promise<MuteMutationResponse>;
  clearMute(name: string): Promise<MuteMutationResponse>;
}

export type LastOpenedSource = "spotlight" | "atime" | "unknown" | string;

export interface LastOpenedEntry {
  ms: number | null;
  source: LastOpenedSource;
}

export type LastOpenedMap = Record<string, LastOpenedEntry>;

export interface LastOpenedResponse {
  lastOpened: LastOpenedMap;
}

export interface LastOpenedRefreshResponse {
  ok: boolean;
  count: number;
  reason?: string;
  error?: string;
}

export interface LastOpenedUpdatedPayload {
  lastOpened: LastOpenedMap;
}

export interface LastOpenedApiContract {
  getLastOpened(): Promise<LastOpenedResponse>;
  refreshLastOpened(): Promise<LastOpenedRefreshResponse>;
  onLastOpenedUpdated(cb: Callback<LastOpenedUpdatedPayload>): Unsubscribe;
}

export interface WindowToggleMaximizeResponse {
  maximized: boolean;
}

export interface WindowApiContract {
  windowMinimize(): Promise<void>;
  windowToggleMaximize(): Promise<WindowToggleMaximizeResponse>;
  windowClose(): Promise<void>;
}

export interface OpenUrlResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

// 闲鱼嵌入模块已移除 (v3.4) — Goofish* 类型与 goofish:* 通道一并删除

export interface OpenUrlApiContract {
  openUrl(url: string): Promise<OpenUrlResponse>;
}

export interface BulkUpgradeItem {
  id: string;
  name?: string;
  source?: string;
  current?: string;
  latest?: string;
  cask?: string;
  bundleName?: string;
  trackId?: string;
  [key: string]: unknown;
}

export type BulkUpgradeProgressStatus =
  | "running"
  | "done"
  | "failed"
  | "skipped";

export interface BulkUpgradeProgressPayload {
  id: string;
  status: BulkUpgradeProgressStatus;
  action?: string;
  reason?: string;
  error?: string;
  output?: string;
  durationMs?: number;
}

export interface BulkUpgradeSucceeded {
  id: string;
  durationMs: number;
  action: string;
}

export interface BulkUpgradeFailed {
  id: string;
  error: string;
  output?: string;
  action?: string;
}

export interface BulkUpgradeSkipped {
  id: string;
  reason: string;
}

export interface BulkUpgradeSummary {
  succeeded: BulkUpgradeSucceeded[];
  failed: BulkUpgradeFailed[];
  skipped: BulkUpgradeSkipped[];
  cancelled: boolean;
}

export interface BulkUpgradeStartResponse {
  ok: boolean;
  count?: number;
  reason?: string;
  error?: string;
}

export interface BulkUpgradeCancelResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface BulkUpgradeApiContract {
  bulkUpgradeStart(
    items: BulkUpgradeItem[],
  ): Promise<BulkUpgradeStartResponse>;
  bulkUpgradeCancel(): Promise<BulkUpgradeCancelResponse>;
  onBulkUpgradeProgress(
    cb: Callback<BulkUpgradeProgressPayload>,
  ): Unsubscribe;
  onBulkUpgradeDone(cb: Callback<BulkUpgradeSummary>): Unsubscribe;
}

export interface ActiveCategoryResponse {
  activeCategory: string;
}

export interface ActiveCategoryMutationResponse extends ActiveCategoryResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface LastActiveNavResponse {
  lastActiveNav: string | null;
}

export interface LastActiveNavMutationResponse extends LastActiveNavResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface NavigationPersistenceApiContract {
  getActiveCategory(): Promise<ActiveCategoryResponse>;
  saveActiveCategory(id: string): Promise<ActiveCategoryMutationResponse>;
  getLastActiveNav(): Promise<LastActiveNavResponse>;
  saveLastActiveNav(key: string): Promise<LastActiveNavMutationResponse>;
}

export interface ConfiguredApp {
  name: string;
  bundle: string;
  download_url?: string;
  detectors?: unknown[];
  [key: string]: unknown;
}

export interface AppConfig {
  check_on_launch: boolean;
  apps: ConfiguredApp[];
  [key: string]: unknown;
}

export interface CachedAppState {
  name?: string;
  [key: string]: unknown;
}

export interface CachedState {
  apps?: Record<string, CachedAppState>;
  [key: string]: unknown;
}

export interface ConfigStateApiContract {
  getConfig(): Promise<AppConfig>;
  getCachedState(): Promise<CachedState | null>;
}

export interface DigestUpdateItem {
  name: string;
  latest_version: string;
  installed_version: string;
}

export interface DigestHotItem {
  title: string;
}

export interface DigestNewsItem {
  title: string;
  url: string;
}

export type DigestSection =
  | { kind: "updates"; items: DigestUpdateItem[] }
  | { kind: "hot"; items: DigestHotItem[] }
  | { kind: "news"; items: DigestNewsItem[] }
  | { kind: "github_releases"; items: Array<{ name: string; owner: string; repo: string; latest_version: string }> };

export interface DigestFetchSuccess {
  ok: true;
  date: string;
  sections: DigestSection[];
  lines: string[];
}

export interface DigestFetchFailure extends IpcFailure {
  ok: false;
  sections: DigestSection[];
  lines: string[];
}

export type DigestFetchResponse = DigestFetchSuccess | DigestFetchFailure;

export interface DigestUpdateSettingsPayload {
  enabled?: boolean;
  time?: string;
}

export interface DigestUpdateSettingsResponse {
  ok: boolean;
  reason?: string;
  error?: string;
}

export interface DigestOpenPayload {
  date: string;
}

export interface DigestApiContract {
  digestFetchSections(): Promise<DigestFetchResponse>;
  digestUpdateSettings(
    payload: DigestUpdateSettingsPayload,
  ): Promise<DigestUpdateSettingsResponse>;
  onDigestOpen(cb: Callback<DigestOpenPayload>): Unsubscribe;
}


export interface TrayPrefsContract {
  version: number;
  segments: Record<string, boolean>;
}

export interface TrayPrefsResponse {
  ok: boolean;
  prefs?: TrayPrefsContract;
  reason?: string;
  error?: string;
}

export interface PulseTrayApiContract {
  openConfig(): void;
  closeConfigModal(): void;
  getPrefs(): Promise<TrayPrefsResponse>;
  savePrefs(prefs: TrayPrefsContract): Promise<TrayPrefsResponse>;
  onOpenConfig(cb: () => void): Unsubscribe;
  onCloseConfigModal(cb: () => void): Unsubscribe;
}

export type ConfigField = "watchlist" | "reminders" | "ai_prompts";

export interface ConfigDiffEntry {
  field: ConfigField;
  status: "removed" | "added" | "same" | "changed";
  currentCount: number;
  incomingCount: number;
  summary: string;
}

export interface ConfigExportSuccess {
  ok: true;
  path: string;
  sizeBytes: number;
  reason?: string;
  error?: string;
}

export interface ConfigExportFailure {
  ok: false;
  reason?: string;
  error?: string;
}

export type ConfigExportResponse = ConfigExportSuccess | ConfigExportFailure;

export interface ConfigImportFields {
  watchlist?: unknown;
  reminders?: unknown;
  ai_prompts?: unknown;
}

export interface ConfigImportSuccess {
  ok: true;
  diff: ConfigDiffEntry[];
  fields: ConfigImportFields;
  filePath: string;
  reason?: string;
  error?: string;
}

export interface ConfigImportFailure {
  ok: false;
  reason?: string;
  error?: string;
  unknownFields?: string[];
}

export type ConfigImportLoadResponse = ConfigImportSuccess | ConfigImportFailure;

export interface ConfigImportApplyPayload {
  fields: ConfigImportFields;
}

export interface ConfigImportApplySuccess {
  ok: true;
  applied: ConfigField[];
  reason?: string;
  error?: string;
}

export interface ConfigImportApplyFailure {
  ok: false;
  reason?: string;
  error?: string;
  applied?: ConfigField[];
}

export type ConfigImportApplyResponse =
  | ConfigImportApplySuccess
  | ConfigImportApplyFailure;

export interface CodexQuotaWindow {
  kind?: "individual";
  limitAmount?: string;
  usedAmount?: string;
  durationMins: number | null;
  remainingPercent: number | null;
  resetsAt: number | null;
}

export interface CodexAccountQuota {
  checkedAt: number;
  windows: CodexQuotaWindow[];
}

export interface CodexAccount {
  name: string;
  email: string | null;
  accountId: string | null;
  plan: string | null;
  refreshedAt: number | null;
  expiresAt: number | null;
  subscriptionUntil: number | null;
  active: boolean;
  quota?: CodexAccountQuota;
}

export type CodexAccountAction =
  | { kind: "list" | "import" | "refresh-quota" }
  | { kind: "export"; name?: string }
  | { kind: "switch" | "delete"; name: string };

export type CodexAccountResult =
  | { ok: true; accounts: CodexAccount[]; current: CodexAccount | null; message?: string }
  | { ok: false; error: string };

export interface CodexAccountsApiContract {
  codexAccounts(action: CodexAccountAction): Promise<CodexAccountResult>;
}

export interface ConfigPortabilityApiContract {
  configExport(pulseVersion?: string): Promise<ConfigExportResponse | null>;
  configImportLoad(): Promise<ConfigImportLoadResponse | null>;
  configImportApply(payload: ConfigImportApplyPayload): Promise<ConfigImportApplyResponse>;
}

export interface FinanceRefreshOptions {
  force?: boolean;
  timeoutMs?: number;
}

export type FinanceNewsSort = "time" | "popularity";

export interface FinanceGetNewsOptions {
  category?: string;
  sort?: FinanceNewsSort;
  search?: string;
}

export interface FinanceArticleIdPayload {
  id: string;
}

export interface FinanceRelatedOptions extends FinanceArticleIdPayload {
  limit?: number;
}

export interface FinanceInterpretOptions extends FinanceArticleIdPayload {
  force?: boolean;
  statePath?: string;
  llmOpts?: Record<string, unknown>;
}

export interface FinanceInterpretClearOptions extends FinanceArticleIdPayload {
  statePath?: string;
}

export interface FinanceAggregateOptions {
  category?: string;
  force?: boolean;
  statePath?: string;
  llmOpts?: Record<string, unknown>;
}

export interface FinanceAiResponse {
  ok: boolean;
  reason?: string;
  error?: string;
  cached?: boolean;
  [key: string]: unknown;
}

export interface FinanceRefreshResponse {
  ok: boolean;
  added?: number;
  total?: number;
  ts?: number;
  errorsPerSource?: Record<string, unknown>;
  reason?: string;
  message?: string;
}

export interface FinanceNewsErrorResponse extends IpcFailure {
  items: FinArticle[];
}

export type FinanceNewsResponse = FinArticle[] | FinanceNewsErrorResponse;

export interface FinanceQuoteSnapshot {
  ts: number;
  indices: Record<string, unknown>;
  fx: Record<string, unknown>;
}

export interface FinanceQuoteErrorResponse extends IpcFailure {
  indices: Record<string, unknown>;
  fx: Record<string, unknown>;
}

export type FinanceQuoteResponse = FinanceQuoteSnapshot | FinanceQuoteErrorResponse;

export interface FinanceGetArticleResponse {
  ok: boolean;
  article?: FinArticle;
  reason?: string;
  message?: string;
}

export interface FinanceMutationResponse {
  ok: boolean;
  id?: string;
  favorited?: boolean;
  reason?: string;
  message?: string;
}

export interface FinanceApiContract {
  financeRefreshNews(opts: FinanceRefreshOptions): Promise<FinanceRefreshResponse>;
  financeGetNews(args: FinanceGetNewsOptions): Promise<FinanceNewsResponse>;
  financeGetCategories(): Promise<Record<string, number>>;
  financeGetArticle(args: FinanceArticleIdPayload): Promise<FinanceGetArticleResponse>;
  financeGetRelated(args: FinanceRelatedOptions): Promise<FinArticle[]>;
  financeRefreshQuotes(opts: FinanceRefreshOptions): Promise<FinanceRefreshResponse>;
  financeGetQuotes(): Promise<FinanceQuoteResponse>;
  financeToggleFavorite(args: FinanceArticleIdPayload): Promise<FinanceMutationResponse>;
  financeMarkRead(args: FinanceArticleIdPayload): Promise<FinanceMutationResponse>;
  financeInterpret(args: FinanceInterpretOptions): Promise<FinanceAiResponse>;
  financeInterpretClear(args: FinanceInterpretClearOptions): Promise<FinanceAiResponse>;
  financeAggregate(args: FinanceAggregateOptions): Promise<FinanceAiResponse>;
  onFinanceNewsUpdated(cb: Callback<unknown>): Unsubscribe;
  onFinanceQuotesUpdated(cb: Callback<unknown>): Unsubscribe;
}

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export interface ThemeStateResponse {
  mode: ThemeMode;
  resolved: ResolvedTheme;
}

export interface ThemeChangedPayload extends ThemeStateResponse {
  source?: "tray" | "system" | "renderer" | string;
}

/** Theme methods exposed on the main renderer API namespace. */
export interface ThemeSyncApiContract {
  themeSet(mode: ThemeMode): Promise<ThemeStateResponse>;
  onThemeChanged(cb: Callback<ThemeChangedPayload>): Unsubscribe;
}

/** Theme get/set methods (v3.4 起从 metalsApi 迁出到顶层 api). */
export interface ThemeControlApiContract extends ThemeSyncApiContract {
  themeGet(): Promise<ThemeStateResponse>;
}

export interface IthomeArticleRecord {
  id: string;
  title?: string;
  link?: string;
  dateKey?: string;
  readAt?: number;
  [key: string]: any;
}

export interface IthomeNewsPayload {
  ok: boolean;
  ts: number;
  articles: Record<string, IthomeArticleRecord>;
  summaries: Record<string, any>;
  favorites: Record<string, any>;
  dayStats: Record<string, { count: number; fetchedAt: number }>;
}

export interface IthomeFetchResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  dateKey?: string;
  added?: number;
  total?: number;
  dayCount?: number;
  ts?: number;
  status?: number;
}

export interface IthomeArticleBodyResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  body: string;
  reason?: string;
  detail?: string;
}

export interface IthomeArticleIdPayload {
  id: string;
}

export interface IthomeSummarizePayload extends IthomeArticleIdPayload {
  force?: number | boolean;
}

export interface IthomeSummaryResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  id?: string;
  text?: string;
  abstract?: string;
  keywords?: string[];
  domain?: string;
  impact?: string;
  cached?: boolean;
  whyImportant?: string;
  risks?: string[];
  followUps?: string[];
  evidence?: string[];
  completeness?: string;
}

export interface IthomeDayDigestPayload {
  dateKey: string;
  force?: number | boolean;
}

export interface IthomeDayDigestResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  dateKey?: string;
  text?: string;
  articleCount?: number;
  generatedAt?: number;
  cached?: boolean;
}

export interface IthomeFavoriteResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  id?: string;
  favorited?: boolean;
}

export interface IthomeApiContract {
  ithomeLoadNews(): Promise<IthomeNewsPayload>;
  ithomeRefreshNews(dateKey: string): Promise<IthomeFetchResponse>;
  ithomeFetchDay(dateKey: string): Promise<IthomeFetchResponse>;
  ithomeFetchArticleBody(payload: IthomeArticleIdPayload): Promise<IthomeArticleBodyResponse>;
  ithomeSummarizeArticle(payload: IthomeSummarizePayload): Promise<IthomeSummaryResponse>;
  ithomeToggleFavorite(payload: IthomeArticleIdPayload): Promise<IthomeFavoriteResponse>;
  ithomeMarkRead(id: string): Promise<{ ok: boolean; reason?: string }>;
  ithomeShareCard(id: string): Promise<any>;
  ithomeDayDigest(payload: IthomeDayDigestPayload): Promise<IthomeDayDigestResponse>;
}


export type DetectResultsExportFormat = "json" | "csv";

export interface DetectResultsExportOptions {
  format: DetectResultsExportFormat;
}

export interface DetectResultsExportResponse extends Omit<IpcFailure, "ok"> {
  ok: boolean;
  path?: string;
  sizeBytes?: number;
  rowCount?: number;
  format?: DetectResultsExportFormat;
}

export interface WechatHotItem {
  rank: number;
  title: string;
  url: string;
  heat?: string;
  tag?: string;
}

export interface WechatHotPayload {
  ok?: true;
  items: WechatHotItem[];
  fetchedAt: number;
  source: string;
}

export interface WechatHotReadResponse {
  ok: boolean;
  readIds?: Record<string, number>;
  reason?: string;
}

export interface WechatHotApiContract {
  wechatHotLoad(): Promise<WechatHotPayload>;
  wechatHotRefresh(): Promise<WechatHotPayload | IpcFailure>;
  wechatHotLoadRead(): Promise<Record<string, number>>;
  wechatHotMarkRead(title: string): Promise<WechatHotReadResponse>;
  onWechatHotUpdated(cb: Callback<WechatHotPayload>): Unsubscribe;
}

// ─── 演出票监控（票牛 + 摩天轮国际站） ────────────────



export interface RecentActivityEntry {
  ts: number;
  kind: string;
  ref: string;
  label: string;
  meta?: Record<string, any>;
  count?: number;
  lastTs?: number;
}

export interface RecentListResponse {
  ok: boolean;
  entries: RecentActivityEntry[];
  reason?: string;
  msg?: string;
}

export interface RecentPushResponse {
  ok: boolean;
  deduped?: boolean;
  reason?: string;
}

export interface RecentUpdatedPayload {
  entries: RecentActivityEntry[];
  deduped?: boolean;
}

export interface RecentApiContract {
  recentList(): Promise<RecentListResponse>;
  recentPush(entry: Omit<RecentActivityEntry, "ts"> & { ts?: number }): Promise<RecentPushResponse>;
  onRecentUpdated(cb: Callback<RecentUpdatedPayload>): Unsubscribe;
}

export type ReminderRepeat = "once" | "daily" | "weekdays" | "weekly";

export type ReminderStatus = "pending" | "fired" | "dismissed";

export interface Reminder {
  id: string;
  title: string;
  triggerAt: number;
  repeat: ReminderRepeat;
  weekday?: number;
  status: ReminderStatus;
  createdAt: number;
  firedAt?: number;
  lastNotifiedAt?: number;
}

export interface ReminderCreateInput {
  title: string;
  triggerAt: number;
  repeat: ReminderRepeat;
  weekday?: number;
}

export type ReminderUpdatePatch = Partial<ReminderCreateInput> & {
  status?: ReminderStatus;
};

export interface ReminderListResponse {
  ok: boolean;
  reminders: Reminder[];
  reason?: string;
  msg?: string;
}

export interface ReminderMutationResponse {
  ok: boolean;
  reminder?: Reminder | null;
  reason?: string;
}

export interface ReminderRemoveResponse {
  ok: boolean;
  reason?: string;
}

export interface ReminderFiredPayload {
  id: string;
  reminder: Reminder;
}

export interface ReminderOpenModalPayload {
  id: string;
}

export interface RemindersApiContract {
  remindersList(): Promise<ReminderListResponse>;
  remindersCreate(input: ReminderCreateInput): Promise<ReminderMutationResponse>;
  remindersUpdate(id: string, patch: ReminderUpdatePatch): Promise<ReminderMutationResponse>;
  remindersRemove(id: string): Promise<ReminderRemoveResponse>;
  remindersMarkDone(id: string): Promise<ReminderMutationResponse>;
  remindersMarkDismissed(id: string): Promise<ReminderMutationResponse>;
  onRemindersFired(cb: Callback<ReminderFiredPayload>): Unsubscribe;
  onRemindersOpenModal(cb: Callback<ReminderOpenModalPayload>): Unsubscribe;
}

export type WatchlistType = "app" | "keyword";

export interface WatchlistItem {
  type?: WatchlistType;
  ref?: string;
  appName?: string;
  addedAt?: number;
  lastNotifiedVersion?: string | null;
  latestVersion?: string;
  lastNotifiedNav?: number | null;
  latestNav?: number;
  lastNotifiedPrice?: number | null;
  latestPrice?: number;
  lastMatchKey?: string | null;
  [key: string]: unknown;
}

export interface WatchlistMutationInput {
  type?: WatchlistType;
  ref?: string;
  appName?: string;
}

export interface WatchlistSuccessResponse {
  ok: true;
  items: WatchlistItem[];
}

export interface WatchlistFailureResponse extends IpcFailure {
  ok: false;
  items?: WatchlistItem[];
}

export type WatchlistResponse =
  | WatchlistSuccessResponse
  | WatchlistFailureResponse;

export interface WatchlistApiContract {
  watchlistList(): Promise<WatchlistResponse>;
  watchlistAdd(payload: WatchlistMutationInput | string): Promise<WatchlistResponse>;
  watchlistRemove(payload: WatchlistMutationInput | string): Promise<WatchlistResponse>;
}

export interface ReleaseNotesSlide {
  title?: string;
  subtitle?: string;
  body?: string;
  [key: string]: unknown;
}

export interface ReleaseNotesSlides {
  version: string;
  slides: ReleaseNotesSlide[];
}

export interface ReleaseNotesPayload {
  version: string;
  changelogMd: string | null;
  slides: ReleaseNotesSlides | null;
  alreadySeen?: boolean;
}

export interface ReleaseNotesMarkSeenResponse {
  ok: boolean;
  version: string;
}

export interface ReleaseNotesApiContract {
  releaseNotes: {
    getCurrent(): Promise<ReleaseNotesPayload | null>;
    getVersion(version: string): Promise<ReleaseNotesPayload | null>;
    markSeen(version: string): Promise<ReleaseNotesMarkSeenResponse>;
  };
}

// ─── 密钥存储 Vault (v2.83 底层保留; v3.4 起面板移除) ─────────────
// 安全约定：vault:list 只返回掩码 hint + note，永不返回 value。
// GitHub token 设置 (SettingsPage) 是仅存的 UI 消费方。
// reveal/copy/export/import 通道已随密钥库面板移除。

/** 附加字段（列表掩码视图）；如 coding plan 的 baseUrl 等 */
export interface VaultFieldMeta {
  label: string;
  /** 掩码预览，同 hint 规则 */
  hint: string;
}

/** 附加字段（明文；set 时传入） */
export interface VaultFieldPlain {
  label: string;
  value: string;
}

export interface VaultEntryMeta {
  id: string;
  name: string;
  category: string;
  /** 掩码预览，如 "sk-…9f3a (43)"；短值 (≤8) 为 "••••" */
  hint: string;
  note: string;
  /** 附加字段掩码列表（v2.84 多字段）；无附加字段时为空数组 */
  fields: VaultFieldMeta[];
  createdAt: number;
  updatedAt: number;
  /** 过期时间 (ms epoch)；null = 未设置 */
  expiresAt: number | null;
}

export interface VaultListResponse {
  ok: boolean;
  reason?: "no_safe_storage";
  entries?: VaultEntryMeta[];
  encryptionAvailable?: boolean;
}

export interface VaultSetInput {
  /** 缺省 = 新建；有值 = 编辑 */
  id?: string;
  name: string;
  category?: string;
  /** 编辑时传空串 = 保持原值 */
  value: string;
  note?: string;
  /** 附加字段。编辑时 undefined = 保持原字段；[] = 清空；字段 value 空串 = 保持该字段原值 */
  fields?: VaultFieldPlain[];
  /** true = 同名条目存在时改为更新（内置条目 github/tmdb 用） */
  upsert?: boolean;
  /** 过期时间："YYYY-MM-DD" | ms | null(清除)；编辑时 undefined = 保持原值 */
  expiresAt?: string | number | null;
}

export type VaultMutationResponse = {
  ok: boolean;
  entry?: VaultEntryMeta;
  reason?: string;
};

export type VaultDeleteResponse = { ok: boolean; reason?: string };

export interface VaultApiContract {
  vaultList(): Promise<VaultListResponse>;
  vaultSet(input: VaultSetInput): Promise<VaultMutationResponse>;
  vaultDelete(id: string): Promise<VaultDeleteResponse>;
}

/** Invoke-side channel map for the migrated domains. */

/** Tray QuickLook 快照（镜像 main/tray-quicklook.ts QuickLookSnapshot + ok 包装） */
export type TrayQuickLookSnapshotResponse =
  | ({
      ok: true;
      total: number;
      updatable: number;
      updates: Array<{ name: string; installed: string; latest: string }>;
      upToDateCount: number;
      errorCount: number;
      lastCheckAt: number | null;
      hasChecked: boolean;
    })
  | { ok: false; reason: "snapshot_failed"; error: string };

/** Tray QuickLook 动作（tray-ql 窗口 → main 单向） */
export type TrayQuickLookActionInput = {
  action: "open-panel" | "check" | "focus-update" | "hide";
  rowName?: string;
};

export interface IpcChannelMap {
  "get-config": { args: []; result: AppConfig };
  "get-cached-state": { args: []; result: CachedState | null };
  "app:get-version": { args: []; result: string };
  "brew-upgrade": { args: [cask: string]; result: BrewUpgradeResponse };
  "get-app-icon": { args: [bundlePath: string]; result: AppIconResponse };
  "finance:refresh-news": { args: [opts: FinanceRefreshOptions]; result: FinanceRefreshResponse };
  "finance:get-news": { args: [args: FinanceGetNewsOptions]; result: FinanceNewsResponse };
  "finance:categories": { args: []; result: Record<string, number> };
  "finance:get-article": { args: [args: FinanceArticleIdPayload]; result: FinanceGetArticleResponse };
  "finance:get-related": { args: [args: FinanceRelatedOptions]; result: FinArticle[] };
  "finance:refresh-quotes": { args: [opts: FinanceRefreshOptions]; result: FinanceRefreshResponse };
  "finance:get-quotes": { args: []; result: FinanceQuoteResponse };
  "finance:toggle-favorite": { args: [args: FinanceArticleIdPayload]; result: FinanceMutationResponse };
  "finance:mark-read": { args: [args: FinanceArticleIdPayload]; result: FinanceMutationResponse };
  "finance:interpret": { args: [args: FinanceInterpretOptions]; result: FinanceAiResponse };
  "finance:interpret-clear": { args: [args: FinanceInterpretClearOptions]; result: FinanceAiResponse };
  "finance:aggregate": { args: [args: FinanceAggregateOptions]; result: FinanceAiResponse };
  "theme:get": { args: []; result: ThemeStateResponse };
  "theme:set": { args: [mode: ThemeMode]; result: ThemeStateResponse };
  "self-update:get-state": { args: []; result: SelfUpdateGetStateResponse };
  "self-update:check": { args: []; result: SelfUpdateActionResponse };
  "self-update:install": { args: []; result: SelfUpdateActionResponse };
  "ai-prompts:load": { args: []; result: AiPromptsLoadResponse };
  "ai-prompts:save": { args: [payload: AiPromptsSavePayload]; result: AiPromptsSaveResponse };
  "ai-prompts:reset": { args: [key: string]; result: AiPromptsResetResponse };
  "ai-tasks:list": { args: [opts?: AiTasksListOptions]; result: AiTasksListResponse };
  "ai-tasks:summarize": { args: [opts: AiTasksSummarizeOptions]; result: AiTasksSummarizeResponse };
  "ai-sessions:open-session": { args: [target: string]; result: AiSessionOpenResponse };
  "ai-sessions:set-key": { args: [providerId: string, apiKey: string]; result: AiKeySetResponse };
  "ai-sessions:clear-key": { args: [providerId: string]; result: AiKeyClearResponse };
  "ai-sessions:has-key": { args: [providerId: string]; result: AiKeyStatusResponse };
  "ai-sessions:healthcheck": { args: [opts: AiHealthcheckOptions]; result: AiHealthcheckResponse };
  "ai-sessions:list-models": { args: [opts: AiListModelsOptions]; result: AiListModelsResponse };
  "ai-sessions:get-config": { args: []; result: AiSessionsConfigResponse };
  "ai-sessions:save-config": { args: [config: AiSessionsConfig | null]; result: AiSessionsConfigResponse };
  "ai:get-shared-config": { args: []; result: AiSharedConfigResponse };
  "ai:chat": { args: [opts: AiChatOptions]; result: AiChatResponse };
  "ai:chat-cancel": { args: []; result: { ok: boolean } };
  "assistant-threads:save": { args: [payload: { threads: unknown[]; activeId: string | null }]; result: { ok: boolean } };
  "assistant-threads:load": { args: []; result: { ok: boolean; threads: unknown[]; activeId: string | null } };
  "assistant-memory:list": { args: []; result: { ok: boolean; items?: Array<{ id: string; text: string; createdAt: number }>; reason?: string } };
  "assistant-memory:remove": { args: [payload: { id?: string; query?: string; index?: number }]; result: { ok: boolean; removed?: boolean; reason?: string } };
  "assistant-memory:clear": { args: []; result: { ok: boolean; reason?: string } };
  "assistant-audit:list": {
    args: [limit?: number];
    result: {
      ok: boolean;
      entries?: Array<{
        ts: number;
        tool: string;
        execution: "main" | "renderer";
        outcome: "denied" | "ok" | "failed";
        durationMs?: number;
        reason?: string;
        paramsDigest?: string;
      }>;
      reason?: string;
    };
  };
  "assistant-audit:clear": { args: []; result: { ok: boolean; reason?: string } };
  "assistant-memory:auto-extract": {
    args: [payload: { messages: Array<{ role?: string; content?: string }> }];
    result: {
      ok: boolean;
      added?: number;
      facts?: string[];
      reason?: string;
      error?: string;
    };
  };
  "assistant:screenshot": { args: []; result: { ok: boolean; dataUrl?: string; reason?: string; error?: string } };
  "feedback:record": { args: [payload: AiFeedbackRecordPayload]; result: AiFeedbackRecordResponse };
  "feedback:export": { args: []; result: AiFeedbackExportResponse };
  "token-budget:get": { args: []; result: TokenBudgetGetResponse };
  "token-budget:set": { args: [config: TokenBudgetConfig]; result: TokenBudgetSetResponse };
  "upgrade-advice:fetch": { args: [opts: AiUpgradeAdviceOptions]; result: AiUpgradeAdviceResponse };
  "upgrade-diagnostics:fetch": {
    args: [opts?: Record<string, unknown> | undefined];
    result: UpgradeDiagnosticsResponse;
  };
  "briefing:fetch-config": {
    args: [opts?: Record<string, unknown> | undefined];
    result: DigestConfigResponse;
  };
  "briefing:save-config": {
    args: [patch: Partial<DailyDigestConfig>];
    result: DigestConfigResponse;
  };
  "briefing:preview": {
    args: [opts?: Record<string, unknown> | undefined];
    result: DigestPreviewResponse;
  };
  "briefing:snapshot:fetch": {
    args: [opts?: Record<string, unknown> | undefined];
    result: BriefingSnapshotResponse;
  };
  "briefing:export": {
    args: [opts?: { regenerate?: boolean } | undefined];
    result: BriefingExportResponse;
  };
  "briefing:show-in-folder": {
    args: [opts: { path: string }];
    result: BriefingShowInFolderResponse;
  };
  "briefing:ingest-github-releases": {
    args: [items: GithubReleaseDigestItem[]];
    result: GithubReleasesIngestResponse;
  };
  "changelog-summary:fetch": { args: [opts: AiChangelogSummaryOptions]; result: AiChangelogSummaryResponse };
  "changelog-risk:fetch": { args: [opts: AiChangelogRiskOptions]; result: AiChangelogRiskResponse };
  "check-updates": { args: []; result: CheckUpdatesResponse };
  "check-updates:cancel": { args: [jobId?: string]; result: CheckCancelResponse };
  "window:minimize": { args: []; result: void };
  "window:toggle-maximize": { args: []; result: WindowToggleMaximizeResponse };
  "window:close": { args: []; result: void };
  "open-url:open": { args: [url: string]; result: OpenUrlResponse };
  "get-mutes": { args: []; result: MutesResponse };
  "set-mute": { args: [name: string, durationSec: number]; result: MuteMutationResponse };
  "clear-mute": { args: [name: string]; result: MuteMutationResponse };
  "get-last-opened": { args: []; result: LastOpenedResponse };
  "refresh-last-opened": { args: []; result: LastOpenedRefreshResponse };
  "bulk-upgrade:start": { args: [items: BulkUpgradeItem[]]; result: BulkUpgradeStartResponse };
  "bulk-upgrade:cancel": { args: []; result: BulkUpgradeCancelResponse };
  "get-active-category": { args: []; result: ActiveCategoryResponse };
  "save-active-category": { args: [id: string]; result: ActiveCategoryMutationResponse };
  "get-last-active-nav": { args: []; result: LastActiveNavResponse };
  "save-last-active-nav": { args: [key: string]; result: LastActiveNavMutationResponse };
  "versions:command-search": { args: [payload: CommandSearchPayload]; result: CommandSearchResponse };
  "github:fetch": { args: [payload: GithubRequestPayload]; result: GithubFetchResponse };
  "github:fetch-release": { args: [payload: GithubRequestPayload]; result: GithubReleaseResponse };
  "ai:parse-readme": { args: [payload: AiReadmeParsePayload]; result: AiReadmeParseResponse };
  "search:query": { args: [payload: { q?: string; source?: string | null }]; result: SearchQueryResponse };
  "search:upsert": { args: [doc: SearchDocument]; result: void };
  "digest:fetch-sections": { args: []; result: DigestFetchResponse };
  "digest:update-settings": { args: [payload: DigestUpdateSettingsPayload]; result: DigestUpdateSettingsResponse };
  "ithome:load-news": { args: []; result: IthomeNewsPayload };
  "ithome:refresh-news": { args: [dateKey: string]; result: IthomeFetchResponse };
  "ithome:fetch-day": { args: [dateKey: string]; result: IthomeFetchResponse };
  "ithome:fetch-article-body": { args: [payload: IthomeArticleIdPayload]; result: IthomeArticleBodyResponse };
  "ithome:summarize-article": { args: [payload: IthomeSummarizePayload]; result: IthomeSummaryResponse };
  "ithome:toggle-favorite": { args: [payload: IthomeArticleIdPayload]; result: IthomeFavoriteResponse };
  "ithome:mark-read": { args: [id: string]; result: { ok: boolean; reason?: string } };
  "ithome:share-card": { args: [payload: { id: string }]; result: any };
  "ithome:day-digest": { args: [payload: IthomeDayDigestPayload]; result: IthomeDayDigestResponse };
  "detect-results:export": { args: [opts: DetectResultsExportOptions]; result: DetectResultsExportResponse };
  "wechat-hot:load": { args: []; result: WechatHotPayload };
  "wechat-hot:refresh": { args: []; result: WechatHotPayload | IpcFailure };
  "wechat-hot:load-read": { args: []; result: Record<string, number> };
  "wechat-hot:mark-read": { args: [title: string]; result: WechatHotReadResponse };
  "recent:list": { args: []; result: RecentListResponse };
  "recent:push": { args: [entry: Omit<RecentActivityEntry, "ts"> & { ts?: number }]; result: RecentPushResponse };
  "tray:get-prefs": { args: []; result: TrayPrefsResponse };
  "tray:save-prefs": { args: [prefs: TrayPrefsContract]; result: TrayPrefsResponse };
  "config:export": { args: [pulseVersion?: string]; result: ConfigExportResponse | null };
  "codex-accounts:manage": { args: [action: CodexAccountAction]; result: CodexAccountResult };
  "config:import-load": { args: []; result: ConfigImportLoadResponse | null };
  "config:import-apply": { args: [payload: ConfigImportApplyPayload]; result: ConfigImportApplyResponse };
  "error:fetch-entries": { args: [opts: ErrorQueryOptions]; result: ErrorEntriesResponse };
  "error:copy-all": { args: []; result: ErrorCopyResponse };
  "error:export-zip": { args: [opts?: Record<string, unknown>]; result: ErrorExportResponse };
  "error:clear-old": { args: [opts?: Record<string, unknown>]; result: ErrorClearResponse };
  "error:open-folder": { args: []; result: ErrorBasicResponse };
  "error:report": { args: [entry: ErrorReportEntry]; result: ErrorReportResponse };
  "diagnostics:fetch": { args: [opts: DiagnosticsFetchOptions]; result: DiagnosticsFetchResponse };
  "diagnostics:fetch-samples": { args: []; result: DiagnosticsSamplesResponse };
  "reminders:list": { args: []; result: ReminderListResponse };
  "reminders:create": { args: [input: ReminderCreateInput]; result: ReminderMutationResponse };
  "reminders:update": { args: [payload: { id: string; patch: ReminderUpdatePatch }]; result: ReminderMutationResponse };
  "reminders:remove": { args: [id: string]; result: ReminderRemoveResponse };
  "reminders:mark-done": { args: [id: string]; result: ReminderMutationResponse };
  "reminders:mark-dismissed": { args: [id: string]; result: ReminderMutationResponse };
  "watchlist:list": { args: []; result: WatchlistResponse };
  "watchlist:add": { args: [payload: WatchlistMutationInput]; result: WatchlistResponse };
  "watchlist:remove": { args: [payload: WatchlistMutationInput]; result: WatchlistResponse };
  "release-notes:get-current": { args: []; result: ReleaseNotesPayload | null };
  "release-notes:get-version": { args: [version: string]; result: ReleaseNotesPayload | null };
  "release-notes:mark-seen": { args: [version: string]; result: ReleaseNotesMarkSeenResponse };
  "vault:list": { args: []; result: VaultListResponse };
  "vault:set": { args: [input: VaultSetInput]; result: VaultMutationResponse };
  "vault:delete": { args: [id: string]; result: VaultDeleteResponse };
  // ── tray / quicklook / share-card 页面通道（独立 preload 桥 + one-way send）──
  // tray:open-config / tray:close-config 双向同名: renderer send → main ipcMain.on;
  // main webContents.send → renderer ipcRenderer.on（tray 按钮推 modal 开关信号）。
  "tray-ql:snapshot": { args: []; result: TrayQuickLookSnapshotResponse };
  "tray-ql:action": { args: [payload: TrayQuickLookActionInput]; result: void };
  "tray-ql:refresh": { args: [snapshot: TrayQuickLookSnapshotResponse]; result: void };
  "tray:open-config": { args: []; result: void };
  "tray:close-config": { args: []; result: void };
  "share-card:ready": { args: []; result: void };
}

export type IpcChannel = keyof IpcChannelMap;
