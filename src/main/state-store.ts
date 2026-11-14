/**
 * src/main/state-store.ts
 *
 * Phase 12: 持久化 last-known 检测结果.
 * Phase 27: 持久化 mutes (per-app 静音状态).
 * Phase 29: 持久化 last_opened (per-app 最近打开时间).
 * Phase A2: 持久化 active_category (Phase A app categorization, 顶部 tab).
 *
 * 数据流:
 *   - 启动时 load() → 给 renderer 当初始 UI (网络抽风时不至于"瞬时瞎")
 *   - 每次 check-updates 完成时 saveAll() → atomic write
 *   - 用户右键 → setMute / clearMute → atomic write (mutes 独立于 apps 写入)
 *
 * 路径: ~/Library/Application Support/AppUpdateChecker/state.json
 * (跟 Electron app.getPath('userData') 一致)
 *
 * Schema:
 *   {
 *     "v": 1,
 *     "ts": 1234567890,           // 最后一次写入时间
 *     "apps": {
 *       "Cursor": {
 *         "name": "Cursor",
 *         "installed_version": "3.6.31",
 *         "latest_version": "3.6.31",
 *         "has_update": false,
 *         "status": "up_to_date",
 *         "source": "brew_formulae",
 *         "note": "",
 *         "bundle": "Cursor.app",
 *         "ts": 1234567890        // 这条结果的检测时间
 *       },
 *       ...
 *     },
 *     "mutes": {                  // Phase 27: per-app 静音
 *       "Cursor": { "until": 1750000000000, "reason": "manual" },
 *       "Kimi":   { "until": 0,             "reason": "manual" }   // 0 = 永远
 *     },
 *     "last_opened": {            // Phase 29: per-app 最近打开
 *       "Cursor":    { "ms": 1750000000000, "source": "spotlight" },
 *       "WorkBuddy": { "ms": null,          "source": "unknown" }
 *     },
 *     "active_category": "ai",    // Phase A: 当前选中的顶部 category tab ('all' | categoryId)
 *     "tray_menu_prefs": {         // Phase v1: tray 菜单项配置选择展示
 *       "version": 1,
 *       "segments": {
 *         "updates": true,         // 🔄 检查更新(动态段)
 *         "ai_usage": true,        // 📊 AI 用量
 *         "check_action": true,    // 底部「检查更新」按钮
 *         "config_action": true    // 底部「打开配置文件」按钮
 *       }
 *     }
 *   }
 *
 * 兼容: 老 state.json 没有 mutes 字段 → load() 视作 {}；v 不变（v=1，向后兼容）
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).
import type * as fsType from "node:fs";
import type * as pathType from "node:path";
import type * as osType from "node:os";

type StateRecord = import("../shared/electron/state-store-adapter").StateRecord;
type _StateFeedbackSample = import("../shared/electron/state-store-adapter").StateFeedbackSample;
type _StateWatchlistItem = import("../shared/electron/state-store-adapter").StateWatchlistItem;
type _StateLastOpenedMap = import("../shared/electron/state-store-adapter").StateLastOpenedMap;
type _StateLLMClassifyMap = import("../shared/electron/state-store-adapter").StateLLMClassifyMap;
type StateRecoveryEvent = import("../shared/electron/state-store-adapter").StateRecoveryEvent;

const fs: typeof fsType = require("fs");
const { renameSync } = fs;
const path: typeof pathType = require("path");
const os: typeof osType = require("os");
// Schema 校验只在 _loadOrThrow 走错误分支时用, 走 happy path (冷启 load)
// 完全不需要。require 本身 cached, 但把 require 挪到函数内, 至少让模块
// evaluate 阶段不需要再触发 state-store-schema.js 的同步求值 (zero deps
// 的小模块, 但养成 "hot path 之外不 import" 的习惯, 后续拆分时省事).
// ponytail: < 1ms 量级, 真要抠直接 lazy import 整个 state-store.js.
type StateSchema = {
  validateState?: (_data: unknown) => { ok: boolean; errors?: unknown[] };
  migrateState?: (_data: unknown) => {
    state: unknown;
    migrated: boolean;
    fromVersion: number;
    toVersion: number;
  };
};

let _schema: StateSchema | null = null;
function _getSchema(): StateSchema {
  if (_schema) return _schema;
  _schema = require("./state-store-schema.ts");
  return _schema!;
}

export class StateCorruptedError extends Error {
  path: string | undefined;
  raw: string | null;
  parseError: Error | null;
  schemaErrors: unknown[];

  constructor(
    message: string,
    {
      path,
      raw = null,
      parseError = null,
      schemaErrors = [],
    }: {
      path?: string;
      raw?: string | null;
      parseError?: Error | null;
      schemaErrors?: unknown[];
    } = {},
  ) {
    super(message);
    this.name = "StateCorruptedError";
    this.path = path;
    this.raw = raw;
    this.parseError = parseError;
    this.schemaErrors = schemaErrors;
  }
}

export const SCHEMA_VERSION = 1;

// ponytail: state maps are JSON bags; typed Record waits schema tighten. Ceiling: any index.
function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const LEGACY_STATE_PATH = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "AppUpdateChecker",
  "state.json",
);

/** Electron userData 下的 state.json; initStateStorePaths() 在 app ready 后设置 */
let _resolvedStatePath: string | null = null;

// Phase Q8: last recovery event (consume-once). Set by loadOrRecover, read by IPC push to renderer.
let _lastRecoveryEvent: StateRecoveryEvent | null = null;

// A3: 搜索索引引用 (setter 注入). saveTaskSummary 写盘后 upsert ai-task doc.
let _searchIndex: { upsert: (_doc: Record<string, unknown>) => void } | null = null;
export function setSearchIndex(si: any) {
  _searchIndex = si;
}

function _upsertAiTaskDoc(entry: any) {
  if (!_searchIndex || !entry || !entry.taskKey) return;
  try {
    const searchText = [entry.title, entry.userGoal, entry.outcome]
      .filter(Boolean)
      .join(" ");
    _searchIndex.upsert({
      id: `ai-task:${entry.taskKey}`,
      source: "ai-task",
      nativeId: entry.taskKey,
      title: entry.title || entry.taskKey,
      snippet: entry.userGoal || "",
      searchText,
      payload: {
        navTarget: "ai-tasks",
        appName: entry.appName,
        dateKey: entry.dateKey,
      },
    });
  } catch {
    /* noop */
  }
}

function _tryGetUserDataDir() {
  try {
    const { app } = require("electron");
    if (app && typeof app.getPath === "function") {
      return app.getPath("userData");
    }
  } catch {
    /* vitest / 非 Electron */
  }
  return null;
}

/**
 * app.whenReady 后调用: state.json 迁到 userData, 与 ai-keys 同目录.
 * @returns {string} 生效的 state 路径
 */
export function initStateStorePaths() {
  const userData = _tryGetUserDataDir();
  if (!userData) {
    _resolvedStatePath = LEGACY_STATE_PATH;
    return _resolvedStatePath;
  }
  const target = path.join(userData, "state.json");
  migrateLegacyStateIfNeeded(target);
  _resolvedStatePath = target;
  return _resolvedStatePath;
}

/**
 * Test-only: 把 state 路径强制设到指定位置, 绕开 defaultPath().
 * 生产代码不要调.
 * @param {string} p  绝对路径, e.g. /tmp/test/state.json
 */
export function _setStatePathForTest(p: any) {
  _resolvedStatePath = p;
}

export function migrateLegacyStateIfNeeded(targetPath: any) {
  try {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });

    const legacyExists = fs.existsSync(LEGACY_STATE_PATH);
    const targetExists = fs.existsSync(targetPath);

    if (!targetExists && legacyExists) {
      fs.copyFileSync(LEGACY_STATE_PATH, targetPath);
      return;
    }

    if (!legacyExists || !targetExists) return;

    const legacy = JSON.parse(fs.readFileSync(LEGACY_STATE_PATH, "utf-8"));
    const current = JSON.parse(fs.readFileSync(targetPath, "utf-8"));
    let merged = false;

    if (legacy.ai_sessions_config && !current.ai_sessions_config) {
      current.ai_sessions_config = legacy.ai_sessions_config;
      merged = true;
    }
    if (legacy.task_summaries && !current.task_summaries) {
      current.task_summaries = legacy.task_summaries;
      merged = true;
    }
    if (merged) {
      writeAtomic(targetPath, current);
    }
  } catch {
    /* 迁移失败不阻塞启动 */
  }
}

// ─── 新字段 preserve helper ─────────────────────────
//
// 用途: 让 saveAll / setMute / clearMute / saveLastOpened / saveActiveCategory
//       / saveTaskSummary / saveAISessionsConfig 在写盘时自动保留这些 "patch 后
//       加的" 字段, 避免被覆盖丢.
//
// 当前 preserve 的字段:
//   - classify_llm_cache: { appName: catId } (Step B LLM classify 用)
//   - task_summaries: { taskKey: entry } (AI 任务总结缓存)
//   - ithome_news: { articles, summaries, favorites, ts } (IT之家新闻, news-store 写入)
//   - reminders: [] (提醒, reminders.js 写入)
//   - recentActivity: [] (最近活动时间线, recent-activity.js 写入)
//
// 旧字段 daily_digests / daily_digest_v2 / last_digest_attempts /
// funds / metals / stockScreener / aiStockAdviseCache / stockDetailCache /
// goofish 已废弃 (v3.4 移除投资/闲鱼/密钥库面板) —
// 不再 preserve, 下次写盘自然消失.
//
// 注: caller 不应该 mutate existing 直接, 应该从 load() 拿 immutable 副本.
// 保留策略: 如果 next 里已经有这字段 (caller 显式设), 用 next 的; 否则从 existing 拿.
const PRESERVE_FIELDS = [
  { key: "classify_llm_cache", kind: "object" },
  { key: "task_summaries", kind: "object", notArray: true },
  { key: "ithome_news", kind: "object", notArray: true },
  { key: "reminders", kind: "array" },
  { key: "recentActivity", kind: "array" },
  // AI 用量相关: ai_usage (snapshot) + ai_usage_history 互不覆盖
  { key: "ai_usage", kind: "object", notArray: true },
  { key: "ai_usage_history", kind: "object", notArray: true },
  { key: "ai_usage_alert_prefs", kind: "object", notArray: true }, // A4: 用量异常告警去重
  { key: "circuitBreakers", kind: "object", notArray: true }, // Phase C1: per-detector circuit breaker state
  { key: "daily_digest", kind: "object", notArray: true }, // Phase I5: daily digest settings + last_push_date
  { key: "tray_menu_prefs", kind: "object", notArray: true }, // Phase v1: tray menu segment prefs
  { key: "startup_samples", kind: "array" }, // Phase Q1 v2: cap-20 ready-time history
  { key: "watchlist", kind: "array" }, // I2 v1: pinned apps, [{appName, addedAt, lastNotifiedVersion}]
  { key: "last_seen_release", kind: "object", notArray: true }, // ON: { version, at } — release notes onboarding
  { key: "wechat_hot", kind: "object", notArray: true }, // I6 v2: { readIds: { title: readAt } } — wechat-hot 已读词
  { key: "ai_prompts", kind: "object", notArray: true }, // A7: { promptId: { system, rules } } — 用户自定义 AI prompt
  { key: "upgrade_advice_cache", kind: "object", notArray: true }, // A2: 升级建议缓存
  { key: "changelog_summary_cache", kind: "object", notArray: true }, // A1: changelog 摘要缓存
  { key: "aiFeedback", kind: "array" }, // A8: AI 反馈样本 cap-500
  { key: "tokenSpend", kind: "object" }, // P71: 每日 token 消耗
  { key: "tokenBudgetConfig", kind: "object" }, // P71: 预算配置 { dailyLimit, mode }
  { key: "overviewCache", kind: "object", notArray: true }, // Task 15: overview AI summary cache { text, fetchedAt }
  { key: "last_active_nav", kind: "string" },  // P-N: HomeGrid 落点
  { key: "upgrade_diagnostics", kind: "object" }, // v3.0 alpha: 升级路径诊断 attempts 环形缓冲 (按 appId 分桶)
  { key: "briefing_snapshot", kind: "object" }, // v3.0 beta: 每日早报最后一次推送的 snapshot (给 Drawer 离线打开)
  { key: "github_releases_digest", kind: "object", notArray: true }, // v3.1: 早报 GitHub 收录更新 { items, ts } (register-briefing ingest 写入)
  { key: "wechatHot", kind: "object", notArray: true }, // v3.1: 微博热搜快照落盘 { items, fetchedAt, source } (register-wechat-hot 写入)
  { key: "cli_packages", kind: "object", notArray: true }, // v3.2: CLI 包扫描 { items, ignored, errors, checkedAt } (cli-packages service 写入)
];
const PRESERVE_KEYS = new Set(PRESERVE_FIELDS.map((spec: any) => spec.key));
const RETIRED_KEYS = new Set([
  "daily_digests",
  "daily_digest_v2",
  "last_digest_attempts",
  "funds",
  "metals",
  "stockScreener",
  "aiStockAdviseCache",
  "stockDetailCache",
  "goofish",
]);

function shouldPreserveValue(val: any, spec: any) {
  if (spec.kind === "array") return Array.isArray(val);
  if (!val || typeof val !== "object") return false;
  if (spec.notArray && Array.isArray(val)) return false;
  return true;
}

function preserveExtraFields(existing: any, next: any) {
  if (!existing || typeof existing !== "object") return next;
  if (!next || typeof next !== "object") return next;
  for (const spec of PRESERVE_FIELDS) {
    if (!(spec.key in next) && shouldPreserveValue(existing[spec.key], spec)) {
      next[spec.key] = existing[spec.key];
    }
  }
  return next;
}

export function defaultPath() {
  if (_resolvedStatePath) return _resolvedStatePath;
  const userData = _tryGetUserDataDir();
  if (userData) return path.join(userData, "state.json");
  return LEGACY_STATE_PATH;
}

// ─── 公共 patch 范式 ─────────────────────────────────────────
//
// 所有 save* 函数共享的写入骨架:
//   1) load existing (没有 → 空 baseline)
//   2) 构造 base next: v / ts / apps / mutes (自动 GC) / last_opened / active_category
//   3) 默认保留 ai_sessions_config (opts.dropAiSessionsConfig=true 时丢弃, 用于显式清空)
//   4) 调 updater(next, existing, now) — 让 caller 把自己负责的字段写到 next
//   5) preserveExtraFields — 把 caller 没动的 "patch 后加的" 字段搬过来
//   6) writeAtomic 落盘
//
// 这样每个 save 函数只保留"我要改哪个字段"的差异, 不能再忘了 preserve.
// 修了一个 pre-existing bug: saveActiveCategory
// 原本没保留 ai_sessions_config, 重构后自动保留.
export function patchState(
  updater: (_next: StateRecord, _existing: StateRecord, _now: number) => void,
  statePath = defaultPath(),
  opts: { dropAiSessionsConfig?: boolean } = {},
) {
  const existing: StateRecord = (load(statePath) as StateRecord | null) || {
    v: SCHEMA_VERSION,
    ts: 0,
    apps: {},
    mutes: {},
  };
  const now = Date.now();
  const next: StateRecord = {
    v: SCHEMA_VERSION,
    ts: now,
    apps: existing.apps || {},
    mutes: cleanExpiredMutes(existing.mutes || {}, now),
    last_opened: existing.last_opened || {},
    active_category: existing.active_category || "all",
  };
  // 保留 schema 尚未认识的顶层字段，兑现 state-store-schema 的 forward-compat
  // 约定。领域字段仍走下面的类型感知 preserveExtraFields，避免把已知坏值原样带回。
  for (const [key, value] of Object.entries(existing)) {
    if (
      key in next ||
      key === "ai_sessions_config" ||
      PRESERVE_KEYS.has(key) ||
      RETIRED_KEYS.has(key)
    ) {
      continue;
    }
    next[key] = value;
  }
  if (!opts.dropAiSessionsConfig && existing.ai_sessions_config) {
    next.ai_sessions_config = existing.ai_sessions_config;
  }
  // preserve 先跑, updater 后跑: updater 拿到的 next 字段已是 existing 副本 (例如 metals),
  // 用 spread `next.metals = { ...next.metals, lastBackfillAt: x }` 不会丢其它子字段.
  // 老实现是 updater 先 preserve 后, updater 看到的 metals 是 undefined → spread 起点是 {}
  // → lastBackfillAt 把 historyMap 整个覆盖掉. 修 #贵金属首次进 tab historyMap 空的 bug.
  preserveExtraFields(existing, next);
  if (typeof updater === "function") {
    updater(next, existing, now);
  }
  writeAtomic(statePath, next);
  return next;
}

/**
 * Phase Q8: internal loader that distinguishes missing / corrupted / valid.
 *  - File missing → return null (cold start, normal)
 *  - File present but invalid JSON → throw StateCorruptedError (parse_failed)
 *  - File present, valid JSON, but fails schema → throw StateCorruptedError (schema_failed)
 *  - File present, valid JSON, valid schema → return parsed state
 *
 * @param {string} statePath
 * @returns {object|null}
 */
function _loadOrThrow(statePath: any) {
  let raw;
  try {
    raw = fs.readFileSync(statePath, "utf-8");
  } catch (err: any) {
    if (err && err.code === "ENOENT") return null; // missing — cold start
    throw err; // permission / IO — propagate (caller will surface)
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e: unknown) {
    const pe = e instanceof Error ? e : new Error(String(e));
    throw new StateCorruptedError(
      `state.json is not valid JSON: ${pe.message}`,
      { path: statePath, raw: raw.slice(0, 1024), parseError: pe },
    );
  }
  const schema = _getSchema();
  const migration = schema.migrateState
    ? schema.migrateState(parsed)
    : { state: parsed, migrated: false, fromVersion: SCHEMA_VERSION, toVersion: SCHEMA_VERSION };
  parsed = migration.state;
  const validated = schema.validateState
    ? schema.validateState(parsed)
    : { ok: true as boolean, errors: [] as unknown[] };
  const { ok, errors } = validated;
  if (!ok) {
    throw new StateCorruptedError("state.json failed schema validation", {
      path: statePath,
      raw: raw.slice(0, 1024),
      schemaErrors: errors,
    });
  }
  if (migration.migrated) {
    writeAtomic(statePath, parsed);
  }
  return parsed;
}

/**
 * 加载 state, 文件不存在/解析失败 → 返回 null (caller 当作"无缓存"处理).
 *
 * Phase 27: mutes 字段是可选的. 老 state.json 没有 mutes → load() 仍返回原对象
 * (mutes 字段为 undefined). mutes 的兜底 (空 map) 在 getMutes/saveAll/setMute
 * 等使用时各自处理 — load() 保持纯读, 不 mutate.
 */
export function load(statePath = defaultPath()) {
  try {
    const raw = fs.readFileSync(statePath, "utf-8");
    const j = JSON.parse(raw);
    if (!j || typeof j !== "object" || !j.apps || typeof j.apps !== "object") {
      return null;
    }
    return j;
  } catch {
    return null;
  }
}

/**
 * 把 results 数组 (来自 worker 的 result 对象) 合并进现有 state 并落盘.
 * - 缺失字段的 app 不动
 * - 新 app 加进去
 * - mutes 字段保留 (不归 0)
 * - 写入是 atomic (写到 .tmp 再 rename), 防止写到一半断电/被杀进程
 *
 * Phase 18: changelog_history 处理. 当 r.latest_version 跟 prev.latest_version 不同 (且 prev 有
 * changelog), 把 prev 的 changelog 推到 prev.changelog_history, 限定最多 10 条.
 */
const CHANGELOG_HISTORY_MAX = 10;
/** 单条 changelog 上限 — 防整页 HTML/RSS 全文把 apps 撑到百 KB 级 */
const CHANGELOG_MAX_CHARS = 20_000;

function clipChangelog(text: any): string {
  if (typeof text !== "string") return "";
  return text.length > CHANGELOG_MAX_CHARS
    ? text.slice(0, CHANGELOG_MAX_CHARS)
    : text;
}

export function saveAll(results: any, statePath = defaultPath()) {
  return patchState((next: any, existing: any, now: any) => {
    const apps = (existing.apps || {}) as Record<string, any>;
    for (const r of results || []) {
      if (!r || !r.name) continue;
      const prev = apps[r.name] || {};

      // Phase 18: 检测到版本变化 → 把旧 changelog 推到 history
      let history = Array.isArray(prev.changelog_history)
        ? prev.changelog_history
        : [];
      const newVersion = r.latest_version;
      const oldVersion = prev.latest_version;
      if (
        newVersion &&
        oldVersion &&
        newVersion !== oldVersion &&
        prev.changelog
      ) {
        history = [
          {
            version: oldVersion,
            changelog: clipChangelog(prev.changelog),
            changelog_url: prev.changelog_url || "",
            ts: prev.ts || now,
          },
          ...history.filter(
            (h: any) => h && h.version !== oldVersion && h.version !== newVersion,
          ),
        ].slice(0, CHANGELOG_HISTORY_MAX);
      }

      apps[r.name] = {
        ...r,
        changelog: clipChangelog(r.changelog),
        ts: now,
        last_notified: prev.last_notified,
        changelog_history: history.length > 0 ? history : undefined,
        // (C2 snooze 字段已退役, 不再 preserve)
      };
    }
    next.apps = apps;
  }, statePath);
}

/**
 * Phase 17: 标记一批 app 已被通知 (写 last_notified). 不影响其它字段.
 * @param {string[]} names
 * @param {string} [statePath]
 */
export function markNotified(names: any, statePath = defaultPath()) {
  if (!Array.isArray(names) || names.length === 0) return null;
  return patchState((next: any) => {
    const apps = (next.apps || {}) as Record<string, any>;
    for (const name of names) {
      if (!name || !apps[name]) continue;
      apps[name] = { ...apps[name], last_notified: next.ts };
    }
    next.apps = apps;
  }, statePath);
}

// ─── Phase 27: Mutes ──────────────────────────────────────────

/**
 * 把单个 result 加/更新进 state (用于更细粒度的写入, 比如每个 worker 跑完就写一次).
 */
export function saveOne(result: any, statePath = defaultPath()) {
  return saveAll([result], statePath);
}

// ─── Phase 27: Mutes ──────────────────────────────────────────

/**
 * 判断单条 mute 是否还有效 (not expired).
 * @param {{until?: number}} mute
 * @param {number} now   epoch ms, 注入便于测试
 * @returns {boolean}
 */
export function isMuteActive(mute: any, now: any = Date.now()) {
  if (!mute || typeof mute !== "object") return false;
  // until=0 → 永远有效
  if (!mute.until) return true;
  // until>0 → 到期时间. now < until → 还有效.
  return typeof now === "number" && now < mute.until;
}

/**
 * 纯函数: 过滤掉过期的 mute entries. 写盘前调用, 保持 state.json 干净.
 * @param {object} mutes
 * @param {number} now
 * @returns {object} 新的 mutes 对象 (新引用, 不 mutate 原对象)
 */
export function cleanExpiredMutes(mutes: any, now: any = Date.now()) {
  if (!mutes || typeof mutes !== "object") return {};
  const out: Record<string, any> = {};
  for (const [name, m] of Object.entries(mutes)) {
    if (isMuteActive(m, now)) out[name] = m;
  }
  return out;
}

/**
 * 读 mutes. 同时清理过期的, 但不自动写盘 (避免每次读都 I/O).
 * 写盘清理交给 setMute/clearMute.
 *
 * @param {string} [statePath]
 * @param {number} [now]   注入便于测试, 默认 Date.now()
 * @returns {object} { [name]: { until, reason } }
 */
export function getMutes(statePath = defaultPath(), now: any = Date.now()) {
  const t = typeof now === "number" ? now : Date.now();
  const s = load(statePath);
  if (!s) return {};
  return cleanExpiredMutes(s.mutes || {}, t);
}

/**
 * 设置某 app 静音. 写入 state.json (mutes 字段).
 * @param {string} name           app name
 * @param {number} untilMs        到期时间 (epoch ms); 0 = 永远
 * @param {string} [reason]       'manual' (default) | 'auto-*'
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function setMute(name: any, untilMs: any, reason: any, statePath = defaultPath()) {
  if (!name || typeof name !== "string") {
    throw new TypeError("setMute: name must be non-empty string");
  }
  if (typeof untilMs !== "number" || !Number.isFinite(untilMs) || untilMs < 0) {
    throw new TypeError(
      "setMute: untilMs must be non-negative finite number (0 = forever)",
    );
  }
  return patchState((next: any, _existing: any) => {
    const mutes = (next.mutes || {}) as Record<string, any>;
    mutes[name] = {
      until: untilMs,
      reason: typeof reason === "string" && reason ? reason : "manual",
    };
    next.mutes = mutes;
  }, statePath);
}

/**
 * 取消某 app 静音 (如果存在).
 * @param {string} name
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function clearMute(name: any, statePath = defaultPath()) {
  if (!name || typeof name !== "string") {
    throw new TypeError("clearMute: name must be non-empty string");
  }
  return patchState((next: any) => {
    const mutes = { ...((next.mutes as Record<string, unknown>) || {}) };
    if (name in mutes) delete mutes[name];
    next.mutes = mutes;
  }, statePath);
}

// ─── Phase 29: Last-opened ───────────────────────────────────

/**
 * 读 last_opened 字段. 老 state.json 无该字段 → {} (兼容).
 * 跟 mutes 不同, last_opened 没有 expiry, 不做 cleanup.
 * @param {string} [statePath]
 * @returns {object} { [name]: { ms: number|null, source: string } }
 */
export function loadLastOpened(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s) return {};
  if (
    !s.last_opened ||
    typeof s.last_opened !== "object" ||
    Array.isArray(s.last_opened)
  )
    return {};
  return s.last_opened;
}

/**
 * 写 last_opened 字段. atomic write, 保留 apps / mutes.
 * @param {object} map  { [name]: { ms, source } }
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveLastOpened(map: any, statePath = defaultPath()) {
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    throw new TypeError("saveLastOpened: map must be plain object");
  }
  return patchState((next: any) => {
    next.last_opened = map;
  }, statePath);
}

// ─── I6 v2: wechat-hot 已读词 ───────────────────────────────

/**
 * 读 wechat_hot.readIds. 老 state.json 无该字段 → {} (兼容).
 * @param {string} [statePath]
 * @returns {Record<string, number>}
 */
export function loadWechatHotRead(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s || !s.wechat_hot || typeof s.wechat_hot !== "object") return {};
  const readIds = s.wechat_hot.readIds;
  if (!readIds || typeof readIds !== "object" || Array.isArray(readIds))
    return {};
  return readIds;
}

/**
 * 写 wechat_hot.readIds. atomic write, 保留所有其它字段.
 * @param {Record<string, number>} readIds
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveWechatHotRead(readIds: any, statePath = defaultPath()) {
  if (!readIds || typeof readIds !== "object" || Array.isArray(readIds)) {
    throw new TypeError("saveWechatHotRead: readIds must be plain object");
  }
  return patchState((next: any) => {
    next.wechat_hot = { readIds };
  }, statePath);
}

// ─── A7: AI prompt 模板化 ────────────────────────────────────

/**
 * 读 ai_prompts. 老 state.json 无该字段 → {} (兼容).
 * @param {string} [statePath]
 * @returns {Record<string, {system: string, rules: string}>}
 */
export function loadAiPrompts(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s || !s.ai_prompts || typeof s.ai_prompts !== "object") return {};
  return s.ai_prompts;
}

/**
 * 写 ai_prompts. atomic write, 保留所有其它字段.
 * @param {Record<string, {system: string, rules: string}>} prompts
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAiPrompts(prompts: any, statePath = defaultPath()) {
  if (!prompts || typeof prompts !== "object" || Array.isArray(prompts)) {
    throw new TypeError("saveAiPrompts: prompts must be plain object");
  }
  return patchState((next: any) => {
    next.ai_prompts = prompts;
  }, statePath);
}

// ─── A2: 升级建议缓存 ────────────────────────────────────────

const UPGRADE_ADVICE_GC_DAYS = 30;

function cleanExpiredUpgradeAdvice(map: any, now: any) {
  if (!map || typeof map !== "object") return {};
  const out: Record<string, any> = {};
  const cutoffMs = now - UPGRADE_ADVICE_GC_DAYS * 86400_000;
  for (const [k, e] of Object.entries(map)) {
    if (!e || typeof e !== "object") continue;
    const generatedAt = (e as { generatedAt?: unknown }).generatedAt;
    if (typeof generatedAt !== "number" || generatedAt < cutoffMs) continue;
    out[k] = e;
  }
  return out;
}

export function loadUpgradeAdviceCache(statePath = defaultPath()) {
  const s = load(statePath);
  if (
    !s ||
    !s.upgrade_advice_cache ||
    typeof s.upgrade_advice_cache !== "object"
  ) {
    return {};
  }
  return cleanExpiredUpgradeAdvice(s.upgrade_advice_cache, Date.now());
}

export function loadUpgradeAdviceEntry(cacheKey: any, statePath = defaultPath()) {
  if (!cacheKey) return null;
  const map = loadUpgradeAdviceCache(statePath) as Record<string, any>;
  return map[cacheKey] || null;
}

export function saveUpgradeAdviceEntry(entry: any, statePath = defaultPath()) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.cacheKey !== "string"
  ) {
    throw new TypeError("saveUpgradeAdviceEntry: entry.cacheKey required");
  }
  return patchState((next: any, existing: any, now: any) => {
    const map = cleanExpiredUpgradeAdvice(
      existing.upgrade_advice_cache || {},
      now,
    );
    map[entry.cacheKey] = { ...entry, generatedAt: entry.generatedAt || now };
    next.upgrade_advice_cache = map;
  }, statePath);
}

// ─── A4: AI 用量异常告警偏好 ─────────────────────────────────

export function loadAiUsageAlertPrefs(statePath = defaultPath()) {
  const s = load(statePath);
  return normalizeAiUsageAlertPrefs(s && s.ai_usage_alert_prefs);
}

export function saveAiUsageAlertPrefs(patch: any, statePath = defaultPath()) {
  return patchState((next: any, existing: any) => {
    const cur = normalizeAiUsageAlertPrefs(existing.ai_usage_alert_prefs);
    next.ai_usage_alert_prefs = normalizeAiUsageAlertPrefs({
      ...cur,
      ...patch,
      lastNotified: {
        ...cur.lastNotified,
        ...(patch.lastNotified || {}),
      },
    });
  }, statePath);
}

function normalizeAiUsageAlertPrefs(raw: any) {
  const {
    DEFAULT_ABS_MIN_PCT,
    DEFAULT_SPIKE_RATIO,
    DEFAULT_RE_ALERT_STEP_PCT,
  } = require("../ai-usage/anomaly-detect.js");
  const out = {
    enabled: true,
    absMinPct: DEFAULT_ABS_MIN_PCT,
    spikeRatio: DEFAULT_SPIKE_RATIO,
    reAlertStepPct: DEFAULT_RE_ALERT_STEP_PCT,
    lastNotified: {},
    // ⚠️ 白名单式 normalize: 新增 prefs 子字段必须同时加进这里, 否则
    // saveAiUsageAlertPrefs 会静默丢掉 (跟 PRESERVE_FIELDS 同一类坑).
    // authWarned: providerId → 上次「登录态失效」提醒时间戳 (去重, 见 ai-usage/auth-watch.ts)
    authWarned: {},
  } as Record<string, any>;
  if (!raw || typeof raw !== "object") return out;
  if (raw.enabled === false) out.enabled = false;
  const abs = Number(raw.absMinPct);
  const ratio = Number(raw.spikeRatio);
  const step = Number(raw.reAlertStepPct);
  if (Number.isFinite(abs) && abs > 0) out.absMinPct = abs;
  if (Number.isFinite(ratio) && ratio > 0) out.spikeRatio = ratio;
  if (Number.isFinite(step) && step > 0) out.reAlertStepPct = step;
  if (raw.lastNotified && typeof raw.lastNotified === "object") {
    out.lastNotified = { ...raw.lastNotified };
  }
  if (raw.authWarned && typeof raw.authWarned === "object") {
    out.authWarned = { ...raw.authWarned };
  }
  return out;
}

// ─── A1: changelog 摘要缓存 (复用 A2 30 天 GC) ───────────────

export function loadChangelogSummaryCache(statePath = defaultPath()) {
  const s = load(statePath);
  if (
    !s ||
    !s.changelog_summary_cache ||
    typeof s.changelog_summary_cache !== "object"
  ) {
    return {};
  }
  return cleanExpiredUpgradeAdvice(s.changelog_summary_cache, Date.now());
}

export function loadChangelogSummaryEntry(cacheKey: any, statePath = defaultPath()) {
  if (!cacheKey) return null;
  const map = loadChangelogSummaryCache(statePath) as Record<string, any>;
  return map[cacheKey] || null;
}

export function saveChangelogSummaryEntry(entry: any, statePath = defaultPath()) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.cacheKey !== "string"
  ) {
    throw new TypeError("saveChangelogSummaryEntry: entry.cacheKey required");
  }
  return patchState((next: any, existing: any, now: any) => {
    const map = cleanExpiredUpgradeAdvice(
      existing.changelog_summary_cache || {},
      now,
    );
    map[entry.cacheKey] = { ...entry, generatedAt: entry.generatedAt || now };
    next.changelog_summary_cache = map;
  }, statePath);
}

// ─── AI 任务总结缓存 (task_summaries) ────────────────────────
// 重做版: 按任务缓存 (不再按天). 30 天外 GC, 跟 mutes 同款处理.
// 字段: task_summaries = { [taskKey]: Entry }
//   taskKey = "<appName>:<sessionId>"
//   Entry   = { taskKey, sessionId, appName, title, userGoal, outcome,
//               provider, model, generatedAt, contentHash, dateKey }

export const TASK_SUMMARIES_GC_DAYS = 30;

/**
 * GC: 删 30 天外的任务总结. 写盘前调.
 * @param {object} map  { [taskKey]: Entry }
 * @param {number} now  epoch ms
 * @returns {object} 新 map (新引用, 不 mutate 原对象)
 */
export function cleanExpiredTaskSummaries(map: any, now: any = Date.now()) {
  if (!map || typeof map !== "object") return {};
  const out: Record<string, any> = {};
  const cutoffMs = now - TASK_SUMMARIES_GC_DAYS * 86400_000;
  for (const [taskKey, e] of Object.entries(map)) {
    if (!e || typeof e !== "object") continue;
    const generatedAt = (e as { generatedAt?: unknown }).generatedAt;
    if (typeof generatedAt !== "number" || generatedAt < cutoffMs) continue;
    out[taskKey] = e;
  }
  return out;
}

/**
 * 读任务总结缓存. 老 state.json (无 task_summaries 字段) → {} (兼容).
 * @param {string} [statePath]
 * @returns {object} { [taskKey]: Entry }
 */
export function loadTaskSummaries(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s) return {};
  if (
    !s.task_summaries ||
    typeof s.task_summaries !== "object" ||
    Array.isArray(s.task_summaries)
  )
    return {};
  return cleanExpiredTaskSummaries(s.task_summaries, Date.now());
}

/**
 * 写一条任务总结. atomic write, 保留其余字段.
 * @param {object} entry   必须含 taskKey
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveTaskSummary(entry: any, statePath = defaultPath()) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.taskKey !== "string" ||
    entry.taskKey.length === 0
  ) {
    throw new TypeError(
      "saveTaskSummary: entry.taskKey must be non-empty string",
    );
  }
  _upsertAiTaskDoc(entry);
  return patchState((next: any, existing: any, now: any) => {
    const map = cleanExpiredTaskSummaries(existing.task_summaries || {}, now) as Record<string, any>;
    map[entry.taskKey] = {
      ...entry,
      generatedAt:
        typeof entry.generatedAt === "number" ? entry.generatedAt : now,
    };
    next.task_summaries = map;
  }, statePath);
}

/**
 * 读 AI sessions config. 老 state.json (无 ai_sessions_config 字段) → null (缺省).
 * @param {string} [statePath]
 * @returns {object|null}
 */
export function loadAISessionsConfig(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s || !s.ai_sessions_config || typeof s.ai_sessions_config !== "object")
    return null;
  return { ...s.ai_sessions_config };
}

/**
 * 写 AI sessions config. atomic write, 保留 apps / mutes / last_opened / active_category / task_summaries.
 * @param {object} cfg
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAISessionsConfig(cfg: any, statePath = defaultPath()) {
  if (cfg != null && typeof cfg !== "object") {
    throw new TypeError("saveAISessionsConfig: cfg must be object or null");
  }
  // cfg=null → 显式清字段: patchState 里的 ai_sessions_config 默认保留要禁用
  return patchState(
    (next: any) => {
      if (cfg != null) next.ai_sessions_config = { ...cfg };
    },
    statePath,
    { dropAiSessionsConfig: cfg == null },
  );
}

export function writeAtomic(filePath: any, data: any) {
  const dir = path.dirname(filePath);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* noop */
  }
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    // compact（去掉 pretty-print）：state.json 已是 MB 级，indent 空白
    // 在每次 mute/nav/收藏 的 read-modify-write 上白占 30%+ 体积与 IO。
    // 人类可读导出走 register-config-portability / detect-results-export 的
    // stringify(..., null, 2)，不经过这里。
    fs.writeFileSync(tmp, JSON.stringify(data), "utf-8");
    fs.renameSync(tmp, filePath);
  } catch (err: any) {
    // 清理 tmp, 重新抛
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* noop */
    }
    throw err;
  }
}

// ─── Phase A (App Categorization): Active category tab ──────────

/**
 * 读 active_category. 缺字段 / 非 string → 'all' 兜底.
 * - 'all' 是合法值, 表示"全部 tab"
 * - 其它合法值是 categoryId (e.g. 'ai', 'dev'), 渲染端用 category.js 验证
 * - 非法值 (object / number / 不存在的 id) → 'all' (spec §7 边界)
 *
 * @param {string} [statePath]
 * @returns {string}  'all' 或 categoryId
 */
export function loadActiveCategory(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s) return "all";
  const v = s.active_category;
  if (typeof v !== "string" || v.length === 0) return "all";
  return v;
}

/**
 * 写 active_category. atomic write, 保留 apps / mutes / last_opened.
 * 写完返完整 state.
 *
 * @param {string} id             'all' 或 categoryId
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveActiveCategory(id: any, statePath = defaultPath()) {
  if (typeof id !== "string" || id.length === 0) {
    throw new TypeError("saveActiveCategory: id must be non-empty string");
  }
  // bug 修复: 老实现没 preserve ai_sessions_config, 走 patchState 自动补上.
  return patchState((next: any) => {
    next.active_category = id;
  }, statePath);
}

// ─── P-N HomeGrid 落点: last_active_nav ──────────

// Phase 9: 从 shared/nav-keys.ts 单一真源派生 (消除跨进程漂移).
// 旧定义漏了 ai-leaderboard (saveLastActiveNav 会 throw), 派生后自动补齐.
import { PERSISTABLE_NAV_VALUES } from "../shared/nav-keys";

/**
 * P-N HomeGrid 落点: 读 last_active_nav.
 * 缺字段 / 非法值 → null (区别于 active_category 'all' 兜底,
 * renderer 需要明确"无历史"信号以决定是否显示首页).
 *
 * @param {string} [statePath]
 * @returns {string|null}
 */
export function loadLastActiveNav(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s) return null;
  const v = s.last_active_nav;
  if (typeof v !== 'string' || !PERSISTABLE_NAV_VALUES.has(v)) return null;
  return v;
}

/**
 * P-N HomeGrid 落点: 写 last_active_nav. atomic write,
 * 自动 preserve apps / mutes / last_opened / active_category / ...
 *
 * @param {string} key             persistable nav key (news/invest/ai-usage/versions/github; legacy keys also accepted)
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 * @throws {TypeError} 非合法 key
 */
export function saveLastActiveNav(key: any, statePath = defaultPath()) {
  if (typeof key !== 'string' || !PERSISTABLE_NAV_VALUES.has(key)) {
    throw new TypeError('saveLastActiveNav: key must be a persistable nav key');
  }
  return patchState((next: any) => {
    next.last_active_nav = key;
  }, statePath);
}

// ─── Phase v1: Tray menu prefs (菜单栏配置选择展示) ─────────

/**
 * 读 tray_menu_prefs. 缺字段 / 非法 → DEFAULT_PREFS (来自 tray-menu-prefs).
 * 永不为 null — 调用方直接当 truthy 对象用.
 * @param {string} [statePath]
 * @returns {{version:number, segments: Record<string, boolean>}}
 */
export function loadTrayMenuPrefs(statePath = defaultPath()) {
  const { DEFAULT_PREFS: DEF, normalizePrefs } = require("./tray-menu-prefs.ts");
  const s = load(statePath);
  if (!s || !s.tray_menu_prefs) return DEF;
  return normalizePrefs(s.tray_menu_prefs);
}

/**
 * 写 tray_menu_prefs. atomic write, 保留 apps / mutes / last_opened / active_category /
 * classify_llm_cache / task_summaries / ithome_news / reminders /
 * recentActivity / ai_usage / ai_usage_history / circuitBreakers / daily_digest 等所有字段
 * (走 patchState 公共范式, 自动 preserve).
 *
 * @param {object} prefs        由 normalizePrefs 归一化过的 prefs 对象
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveTrayMenuPrefs(prefs: any, statePath = defaultPath()) {
  const { normalizePrefs } = require("./tray-menu-prefs.ts");
  const normalized = normalizePrefs(prefs);
  return patchState((next: any) => {
    next.tray_menu_prefs = normalized;
  }, statePath);
}

// ─── Phase I5: Daily Digest (notification settings) ──────────

/**
 * Phase I5: write daily_digest sub-state. Atomic write, preserves other fields.
 * @param {{enabled?: boolean, time?: string, last_push_date?: string|null}} cfg
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveDailyDigest(cfg: any, statePath = defaultPath()) {
  if (cfg == null || typeof cfg !== "object" || Array.isArray(cfg)) {
    throw new TypeError("saveDailyDigest: cfg must be plain object");
  }
  return patchState((next: any, existing: any) => {
    const prev =
      existing.daily_digest && typeof existing.daily_digest === "object"
        ? existing.daily_digest
        : {};
    next.daily_digest = { ...prev, ...cfg };
  }, statePath);
}

/**
 * v3.1: 早报 GitHub 收录更新 digest — renderer 检查完 release 后经 IPC ingest.
 * @param {Array} items [{name, owner, repo, latest_version, published_at}]
 */
export function saveGithubReleasesDigest(items: any, statePath = defaultPath()) {
  if (!Array.isArray(items)) {
    throw new TypeError("saveGithubReleasesDigest: items must be array");
  }
  return patchState((next: any) => {
    next.github_releases_digest = { items: items.slice(0, 20), ts: Date.now() };
  }, statePath);
}

/**
 * v3.1: 微博热搜快照落盘 — register-wechat-hot 的 cache onUpdate 时调用.
 * 早报 aggregate 读 s.wechatHot.items; 注意与 wechat_hot (已读词 readIds) 是两个键.
 */
export function saveWechatHotSnapshot(payload: any, statePath = defaultPath()) {
  if (payload == null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("saveWechatHotSnapshot: payload must be plain object");
  }
  return patchState((next: any) => {
    next.wechatHot = {
      items: Array.isArray(payload.items) ? payload.items.slice(0, 50) : [],
      fetchedAt: payload.fetchedAt || Date.now(),
      source: payload.source || "",
    };
  }, statePath);
}

/**
 * v3.2: CLI 包扫描结果 (npm -g / pip / brew formulae) — cli-packages service 写入.
 * items 上限 500 (brew formulae 可能上百行).
 */
export function saveCliPackages(data: any, statePath = defaultPath()) {
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("saveCliPackages: data must be plain object");
  }
  return patchState((next: any) => {
    next.cli_packages = {
      items: Array.isArray(data.items) ? data.items.slice(0, 500) : [],
      ignored: Array.isArray(data.ignored) ? data.ignored.slice(0, 200) : [],
      errors: Array.isArray(data.errors) ? data.errors.slice(0, 10) : [],
      checkedAt: typeof data.checkedAt === "number" ? data.checkedAt : 0,
    };
  }, statePath);
}

/**
 * Phase I5 + A7: read daily_digest sub-state. Missing/invalid → default shape.
 * @param {string} [statePath]
 * @returns {{enabled: boolean, time: string, last_push_date: string|null}}
 */
export function loadDailyDigest(statePath = defaultPath()) {
  const s = load(statePath);
  const def = { enabled: true, time: "08:30", last_push_date: null };
  if (
    !s ||
    !s.daily_digest ||
    typeof s.daily_digest !== "object" ||
    Array.isArray(s.daily_digest)
  )
    return def;
  return {
    enabled:
      typeof s.daily_digest.enabled === "boolean"
        ? s.daily_digest.enabled
        : def.enabled,
    time:
      typeof s.daily_digest.time === "string" ? s.daily_digest.time : def.time,
    last_push_date:
      typeof s.daily_digest.last_push_date === "string"
        ? s.daily_digest.last_push_date
        : null,
  };
}

// ─── v3.0 alpha: digest 完整配置 (含模块订阅 + LLM 改写开关) ──────
const DIGEST_SECTIONS_DEFAULT = ["updates", "hot", "news", "ai_usage"];
const VALID_HHMM = /^([01]?\d|2[0-3]):[0-5]\d$/;

function _normalizeDigestConfig(raw: any) {
  const out = {
    enabled: true,
    time: "08:30",
    quiet_hours_start: null,
    quiet_hours_end: null,
    subscribed_sections: [...DIGEST_SECTIONS_DEFAULT],
    llm_rewrite_enabled: false,
    last_push_date: null,
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  if (raw.enabled === false) out.enabled = false;
  if (typeof raw.time === "string" && VALID_HHMM.test(raw.time)) out.time = raw.time;
  if (typeof raw.quiet_hours_start === "string" && VALID_HHMM.test(raw.quiet_hours_start)) {
    out.quiet_hours_start = raw.quiet_hours_start;
  }
  if (typeof raw.quiet_hours_end === "string" && VALID_HHMM.test(raw.quiet_hours_end)) {
    out.quiet_hours_end = raw.quiet_hours_end;
  }
  if (Array.isArray(raw.subscribed_sections)) {
    const valid = raw.subscribed_sections.filter(
      (k: unknown): k is string =>
        typeof k === "string" && DIGEST_SECTIONS_DEFAULT.includes(k),
    );
    if (valid.length > 0) out.subscribed_sections = valid;
  }
  if (raw.llm_rewrite_enabled === true) out.llm_rewrite_enabled = true;
  if (typeof raw.last_push_date === "string") out.last_push_date = raw.last_push_date;
  return out;
}

/**
 * 读 daily_digest 完整配置 (v3 alpha). 老 state.json 缺字段 → 走默认.
 * @param {string} [statePath]
 * @returns {object} normalized DailyDigestConfig
 */
export function loadDailyDigestConfig(statePath = defaultPath()) {
  const s = load(statePath);
  if (
    !s ||
    !s.daily_digest ||
    typeof s.daily_digest !== "object" ||
    Array.isArray(s.daily_digest)
  ) {
    return _normalizeDigestConfig(null);
  }
  return _normalizeDigestConfig(s.daily_digest);
}

/**
 * 写 daily_digest 完整配置 (v3 alpha). patchState 自动 preserve.
 * @param {object} patch   任意字段子集, 未传字段保留旧值
 * @param {string} [statePath]
 * @returns {object} normalized DailyDigestConfig  (写盘后的最终值)
 */
export function saveDailyDigestConfig(patch: any, statePath = defaultPath()) {
  if (patch != null && (typeof patch !== "object" || Array.isArray(patch))) {
    throw new TypeError("saveDailyDigestConfig: patch must be plain object");
  }
  return patchState((next: any, existing: any) => {
    const merged = _normalizeDigestConfig({
      ...(existing.daily_digest || {}),
      ...(patch || {}),
    });
    next.daily_digest = merged;
  }, statePath);
}

// ─── v3.0 beta: BriefingSnapshot 持久化 ─────────────────────
//
// 用途: 每日早报推送后, 把当次 sections + lines + rewritten 标志落盘.
//   - Drawer 离线打开时优先用这个快照 (避免空白屏)
//   - tray quick look "今日早报" 行也读这个
//
// 只保留最近 1 份 snapshot; 不做历史 (保持 state.json 体积).

/**
 * 读最近一次推送的早报 snapshot. 老 state.json 无 briefing_snapshot → null.
 * @param {string} [statePath]
 * @returns {object|null}
 */
export function loadBriefingSnapshot(statePath = defaultPath()) {
  const s = load(statePath);
  const snap = s && s.briefing_snapshot;
  if (!snap || typeof snap !== "object" || Array.isArray(snap)) return null;
  const { date, generatedAt, sections, lines, rewritten } = snap as any;
  if (typeof date !== "string" || typeof generatedAt !== "number") return null;
  if (!Array.isArray(sections) || !Array.isArray(lines)) return null;
  return {
    date,
    generatedAt,
    sections,
    lines,
    rewritten: rewritten === true,
  };
}

/**
 * 写最近一次推送的早报 snapshot. patchState 自动 preserve.
 * @param {{date: string, generatedAt: number, sections: any[], lines: string[], rewritten?: boolean}} entry
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveBriefingSnapshot(entry: any, statePath = defaultPath()) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.date !== "string" ||
    typeof entry.generatedAt !== "number" ||
    !Array.isArray(entry.sections) ||
    !Array.isArray(entry.lines)
  ) {
    throw new TypeError(
      "saveBriefingSnapshot: entry must have date, generatedAt, sections[], lines[]",
    );
  }
  return patchState((next: any) => {
    next.briefing_snapshot = {
      date: entry.date,
      generatedAt: entry.generatedAt,
      sections: entry.sections,
      lines: entry.lines,
      rewritten: entry.rewritten === true,
    };
  }, statePath);
}

// ─── AI 配额快照 (ai_usage) ───────────────────────────────────
//
// 用途: 缓存 minimax coding plan 配额快照, 用于:
//   - 启动时给 renderer 当 initial UI (网络抽风时不"瞬时瞎")
//   - 上次 fetch 失败时, 仍能展示 last known snapshot
//
// v1 平铺 schema (单 minimax) 已废弃 — 现走 v2 多 provider (见下方).
// 这两个旧函数保留作向后兼容: 读写都落到 v2 的 providers.minimax 槽,
// 老调用方 / 老测试无需改动.

/**
 * 读 AI 配额快照 (minimax, v1 兼容). 内部走 v2 providers.minimax.
 * 老 state.json (无 ai_usage) → null.
 * @param {string} [statePath]
 * @returns {object|null}
 */
export function loadAiUsageSnapshot(statePath = defaultPath()) {
  return loadAiUsageSnapshotProvider("minimax", statePath);
}

/**
 * 写 AI 配额快照 (minimax, v1 兼容). 内部走 v2 providers.minimax.
 * @param {object} snapshot  必须含 provider / region / fetchedAt
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAiUsageSnapshot(snapshot: any, statePath = defaultPath()) {
  return saveAiUsageSnapshotProvider(
    (snapshot && snapshot.provider) || "minimax",
    snapshot,
    statePath,
  );
}

// ─── AI 配额历史 (ai_usage_history) ─────────────────────────────
//
// 用途: 每天累积 minimax coding plan 5h 窗口的 used, 用于 sparkline 趋势图.
// 每次 fetch 成功后, 拿当前 used (取当天最大值) 写回当天 entry.
//
// Schema: state.json.ai_usage_history = { days: [{date, used, percent, updatedAt}] }
//   date     "YYYY-MM-DD" (本地时区), 唯一 key
//   used     当天 used 的最大值 (used 是累积量, 可能因 5h 窗口重置回落)
//   percent  当天 used 最高时的 percent
//   updatedAt epoch ms
//
// 保留 30 天 (GC 删更早的), 不让文件无限涨.

export const USAGE_HISTORY_GC_DAYS = 30;
export const USAGE_HISTORY_MAX_DAYS = 30;

/**
 * GC: 删 30 天外的 entry. 写盘前调.
 * @param {Array<{date: string}>|null|undefined} days
 * @returns {Array}
 */
export function cleanExpiredUsageHistory(days: any) {
  if (!Array.isArray(days)) return [];
  // 简单按 date string 倒序排, 截前 N 条. YYYY-MM-DD 可直接字符串比较.
  const sorted = [...days]
    .filter((d: any) => d && typeof d === "object" && typeof d.date === "string")
    .sort((a: any, b: any) => (a.date < b.date ? 1 : -1));
  return sorted.slice(0, USAGE_HISTORY_MAX_DAYS);
}

/**
 * 读 AI 用量历史 (minimax, v1 兼容). 内部走 v2 providers.minimax.
 * @param {string} [statePath]
 * @returns {{days: Array}}
 */
export function loadAiUsageHistory(statePath = defaultPath()) {
  return loadAiUsageHistoryProvider("minimax", statePath);
}

/**
 * 追加/更新一天的 entry (minimax, v1 兼容). 内部走 v2 providers.minimax.
 * @param {{date: string, used: number, percent?: number|null}} entry
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function appendAiUsageHistoryDay(entry: any, statePath = defaultPath()) {
  return appendAiUsageHistoryDayProvider("minimax", entry, statePath);
}

// ─── AI 配额快照 (v2 多 provider) ─────────────────────────────
//
// v2 schema:
//   state.json.ai_usage = {
//     schema_version: 2,
//     providers: {
//       minimax: { provider, region, fetchedAt, endpoint, windows: {...}, ... },
//       glm:     { ... },
//     },
//   }
//   state.json.ai_usage_history = {
//     schema_version: 2,
//     providers: {
//       minimax: { days: [...] },
//       glm:     { days: [...] },
//     },
//   }
//
// 历史 v1 (平铺单 minimax) 由 _ensureAiUsageV2 惰性迁移.
// 注: providerId 不做白名单校验 (只要非空字符串), 所以这里不需要 provider 列表常量.

function _isAiUsageV2(val: any) {
  return (
    val &&
    typeof val === "object" &&
    !Array.isArray(val) &&
    val.schema_version === 2 &&
    val.providers &&
    typeof val.providers === "object"
  );
}

/**
 * 读 ai_usage, 保证返回 v2 形状 { schema_version, providers }.
 * 盘上是 v1 平铺 (有 ai_usage 但无 schema_version) → 提升为 v2 并落盘一次性迁移.
 * 盘上无 ai_usage → 返回 v2 空壳 (providers={}).
 * @param {string} [statePath]
 * @returns {{schema_version:2, providers: object}}
 */
function _ensureAiUsageV2(statePath = defaultPath()) {
  const s = load(statePath);
  const empty = { schema_version: 2, providers: {} };
  if (
    !s ||
    !s.ai_usage ||
    typeof s.ai_usage !== "object" ||
    Array.isArray(s.ai_usage)
  ) {
    return empty;
  }
  if (_isAiUsageV2(s.ai_usage)) {
    return { schema_version: 2, providers: { ...s.ai_usage.providers } };
  }
  // v1 平铺 → 当 minimax
  const migrated = {
    schema_version: 2,
    providers: { minimax: { ...s.ai_usage } },
  };
  patchState((next: any) => {
    next.ai_usage = migrated;
  }, statePath);
  return migrated;
}

/**
 * 读某 provider 的 AI 配额快照. 无 → null.
 * @param {string} providerId
 * @param {string} [statePath]
 * @returns {object|null}
 */
export function loadAiUsageSnapshotProvider(providerId: any, statePath = defaultPath()) {
  if (typeof providerId !== "string" || !providerId) return null;
  const v2 = _ensureAiUsageV2(statePath);
  const snap = v2.providers[providerId];
  if (!snap || typeof snap !== "object") return null;
  return { ...snap };
}

/**
 * 写某 provider 的快照 (atomic, 不影响其它 provider / 字段).
 * @param {string} providerId
 * @param {object} snapshot
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAiUsageSnapshotProvider(
  providerId: any,
  snapshot: any,
  statePath = defaultPath(),
) {
  if (typeof providerId !== "string" || !providerId) {
    throw new TypeError(
      "saveAiUsageSnapshotProvider: providerId must be non-empty string",
    );
  }
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw new TypeError(
      "saveAiUsageSnapshotProvider: snapshot must be plain object",
    );
  }
  const v2 = _ensureAiUsageV2(statePath);
  v2.providers[providerId] = { ...snapshot };
  return patchState((next: any) => {
    next.ai_usage = { schema_version: 2, providers: { ...v2.providers } };
  }, statePath);
}

/**
 * 读某 provider 的 history. 无 → { days: [] }.
 * @param {string} providerId
 * @param {string} [statePath]
 * @returns {{days: Array}}
 */
export function loadAiUsageHistoryProvider(providerId: any, statePath = defaultPath()) {
  if (typeof providerId !== "string" || !providerId) return { days: [] };
  const s = load(statePath);
  if (!s || !s.ai_usage_history || typeof s.ai_usage_history !== "object") {
    return { days: [] };
  }
  let days;
  if (_isAiUsageV2(s.ai_usage_history)) {
    const ph =
      s.ai_usage_history.providers && s.ai_usage_history.providers[providerId];
    days = ph && Array.isArray(ph.days) ? ph.days : [];
  } else if (providerId === "minimax") {
    // v1 平铺 history → minimax
    days = Array.isArray(s.ai_usage_history.days)
      ? s.ai_usage_history.days
      : [];
  } else {
    days = [];
  }
  return { days: cleanExpiredUsageHistory(days) };
}

/**
 * 追加/更新某 provider 当天的 history entry.
 * @param {string} providerId
 * @param {{date: string, used?: number, percent: number}} entry
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function appendAiUsageHistoryDayProvider(
  providerId: any,
  entry: any,
  statePath = defaultPath(),
) {
  if (typeof providerId !== "string" || !providerId) {
    throw new TypeError(
      "appendAiUsageHistoryDayProvider: providerId must be non-empty string",
    );
  }
  // 复用 v1 的 entry 校验逻辑 (日期格式 + percent 0-100 + used 类型)
  // 直接调 appendAiUsageHistoryDay 会写到 v1 平铺, 这里要写到 v2 providers 槽.
  if (
    !entry ||
    typeof entry.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
  ) {
    throw new TypeError(
      "appendAiUsageHistoryDayProvider: entry.date must be YYYY-MM-DD",
    );
  }
  if (
    typeof entry.percent !== "number" ||
    !Number.isFinite(entry.percent) ||
    entry.percent < 0 ||
    entry.percent > 100
  ) {
    throw new TypeError(
      "appendAiUsageHistoryDayProvider: entry.percent must be 0-100 number",
    );
  }
  if (
    entry.used != null &&
    (typeof entry.used !== "number" ||
      !Number.isFinite(entry.used) ||
      entry.used < 0)
  ) {
    throw new TypeError(
      "appendAiUsageHistoryDayProvider: entry.used (if present) must be non-negative number",
    );
  }

  const existing = load(statePath) || {
    v: SCHEMA_VERSION,
    ts: 0,
    apps: {},
    mutes: {},
  };
  const cur = existing.ai_usage_history;
  let providers;
  if (cur && _isAiUsageV2(cur)) {
    providers = { ...cur.providers };
  } else if (cur && Array.isArray(cur.days)) {
    // v1 平铺 → minimax
    providers = { minimax: { days: cur.days } };
  } else {
    providers = {};
  }
  const slot = providers[providerId];
  const oldDays = slot && Array.isArray(slot.days) ? slot.days : [];
  const map = new Map();
  for (const d of oldDays) {
    if (d && typeof d.date === "string") map.set(d.date, d);
  }
  const prev = map.get(entry.date);
  const percent = Math.max(
    prev && typeof prev.percent === "number" ? prev.percent : 0,
    entry.percent,
  );
  let used = prev && typeof prev.used === "number" ? prev.used : null;
  if (typeof entry.used === "number") {
    used = Math.max(used == null ? 0 : used, entry.used);
  }
  map.set(entry.date, {
    date: entry.date,
    percent,
    used: typeof used === "number" ? used : null,
    updatedAt: Date.now(),
  });
  providers[providerId] = { days: cleanExpiredUsageHistory([...map.values()]) };

  return patchState((next: any) => {
    next.ai_usage_history = { schema_version: 2, providers: { ...providers } };
  }, statePath);
}

//
// 用途: 启动时把 "Step B 之前已经分类过的 app" 从 state.json 拿出来,
// 注入到 category module 的 LLM cache (避免重复调 LLM).
// 写盘函数: main 调 LLM 拿到结果后, merge 旧值 + 新值再写盘 (不丢).
//
// Schema: state.json.classify_llm_cache = { "kimi": "ai", "kodi": "media", ... }
// key 是 lowercase appName (跟 category module 一致).

export function loadLLMClassifyCache(statePath = defaultPath()) {
  const s = load(statePath);
  if (
    !s ||
    !s.classify_llm_cache ||
    typeof s.classify_llm_cache !== "object" ||
    Array.isArray(s.classify_llm_cache)
  )
    return {};
  // 简单 trim: 只保留 string → string
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(s.classify_llm_cache)) {
    if (
      typeof k === "string" &&
      k.length > 0 &&
      typeof v === "string" &&
      v.length > 0
    ) {
      out[k] = v;
    }
  }
  return out;
}

export function saveLLMClassifyCache(map: any, statePath = defaultPath()) {
  if (map == null || typeof map !== "object" || Array.isArray(map)) {
    throw new TypeError("saveLLMClassifyCache: map must be plain object");
  }
  // 简单 trim
  const trimmed: Record<string, any> = {};
  for (const [k, v] of Object.entries(map)) {
    if (
      typeof k === "string" &&
      k.length > 0 &&
      typeof v === "string" &&
      v.length > 0
    ) {
      trimmed[k] = v;
    }
  }
  return patchState((next: any, existing: any) => {
    // 合并: 旧值 + 新值, 新值覆盖旧值 (新分类优先)
    next.classify_llm_cache = {
      ...((existing.classify_llm_cache as Record<string, unknown>) || {}),
      ...trimmed,
    };
  }, statePath);
}

function _backupCorruptState(statePath: any) {
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  // Pattern: <dirname>/state.corrupt-<ts>.json
  //  - "state.corrupt-" 是固定的字面 anchor, 测试 + 取证都靠它一眼定位损坏的 backup.
  //  - 时间戳 (ISO 替换 : 和 .) 防止同一次启动内多次损坏互相覆盖.
  //  - 跟原 statePath 的 basename 解耦, 即使将来 statePath 改名也不会污染历史 backup.
  const dir = path.dirname(statePath);
  const backupPath = path.join(dir, `state.corrupt-${ts}.json`);
  try {
    renameSync(statePath, backupPath);
    return { ok: true, backupPath };
  } catch (err: any) {
    // Best-effort: backup failure must not block startup
    try {
      const { mainLog } = require("./log.ts");
      mainLog.warn(
        `state-store: failed to back up corrupt state to ${backupPath}: ${errMsg(err)}`,
      );
    } catch {
      /* log module may not exist in test env; swallow */
    }
    return { ok: false, error: errMsg(err) };
  }
}

/**
 * Phase Q8: safe startup entry point. On corrupt state, back up the file and
 * return null (so the caller falls back to the default baseline). Records
 * the recovery event for the renderer to consume via getLastRecoveryEvent.
 *
 * @param {string} [statePath]
 * @returns {object|null}
 */
export function loadOrRecover(statePath = defaultPath()) {
  try {
    const state = _loadOrThrow(statePath);
    // Successful load — clear any stale event from a previous boot
    _lastRecoveryEvent = null;
    return state;
  } catch (err: any) {
    if (err instanceof StateCorruptedError) {
      const backup = _backupCorruptState(statePath);
      const event = {
        path: statePath,
        backup: backup.ok ? backup.backupPath : null,
        backupFailed: !backup.ok,
        reason: err.parseError ? "parse_failed" : "schema_failed",
        errors:
          Array.isArray(err.schemaErrors) && err.schemaErrors.length > 0
            ? err.schemaErrors
            : err.parseError && err.parseError.message
              ? [err.parseError.message]
              : [],
        ts: Date.now(),
      };
      _lastRecoveryEvent = event as StateRecoveryEvent;
      return null; // baseline will be used by patchState
    }
    throw err; // unrelated IO error — propagate
  }
}

/**
 * Phase Q8: consume-once accessor for the last recovery event. Returns the
 * event on first call, null thereafter. The renderer asks for this once at
 * bootstrap; if null, no banner is shown.
 */
export function getLastRecoveryEvent() {
  const evt = _lastRecoveryEvent;
  _lastRecoveryEvent = null; // consume
  return evt;
}

// ─── ON: release notes onboarding — last_seen_release ──────────
//
// 用途: 记录用户最近一次看完 release notes 的版本. 启动时 main 比对
// app.getVersion() 和 last_seen_release.version, 不一致就弹向导.
// 老 state.json (无 last_seen_release 字段) / 损坏 → null (兜底, 视为未看).
//
// 跟 mutes 平级, 走 patchState 保留 (PRESERVE_FIELDS 登记).

/**
 * @param {string} [statePath]
 * @returns {{version: string, at: number} | null}
 */
export function getLastSeenRelease(statePath = defaultPath()) {
  const s = load(statePath);
  if (!s || !s.last_seen_release) return null;
  const { version, at } = s.last_seen_release;
  if (typeof version !== "string" || typeof at !== "number") return null;
  return { version, at };
}

/**
 * @param {string} version semver string
 * @param {number} at      epoch ms
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function setLastSeenRelease(version: any, at: any, statePath = defaultPath()) {
  if (typeof version !== "string" || !version) {
    throw new TypeError("setLastSeenRelease: version must be non-empty string");
  }
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0) {
    throw new TypeError(
      "setLastSeenRelease: at must be non-negative finite number",
    );
  }
  return patchState((next: any) => {
    next.last_seen_release = { version, at };
  }, statePath);
}

// ─── Phase Q1 v2: startup samples (启动耗时历史) ──────────────

/**
 * @param {string} [statePath]
 * @returns {Array<{ts:number, readyMs:number}>} 倒序, 最新在前
 */
export function loadStartupSamples(statePath = defaultPath()) {
  try {
    const s = load(statePath);
    const arr = s && s.startup_samples;
    if (!Array.isArray(arr)) return [];
    // 兼容容错: 每条只保留 { ts, readyMs } 两个 number 字段
    return arr
      .filter(
        (e: any) => e && typeof e === "object" && typeof e.readyMs === "number",
      )
      .map((e: any) => ({ ts: e.ts || 0, readyMs: e.readyMs }));
  } catch {
    return [];
  }
}

/**
 * @param {Array<{ts:number, readyMs:number}>} samples  caller 自己负责 cap (建议 20)
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveStartupSamples(samples: any, statePath = defaultPath()) {
  const safe = Array.isArray(samples) ? samples : [];
  return patchState((next: any) => {
    next.startup_samples = safe;
  }, statePath);
}

/**
 * A8: load AI 反馈样本 (cap 500, 由 ai-feedback-store.pruneToCap 维护).
 * 无字段 / 损坏 → []. caller (IPC) 负责 dedupe + cap.
 * @param {string} [statePath]
 * @returns {Array<object>}
 */
export function loadAiFeedback(statePath = defaultPath()) {
  const s = load(statePath);
  const arr = s && s.aiFeedback;
  return Array.isArray(arr) ? arr : [];
}

/**
 * A8: save AI 反馈样本. 非数组忽略 (防御). 不破坏其它字段 (走 patchState).
 * @param {Array<object>} samples
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAiFeedback(samples: any, statePath = defaultPath()) {
  if (!Array.isArray(samples)) return load(statePath);
  return patchState((next: any) => {
    next.aiFeedback = samples;
  }, statePath);
}

/**
 * P71: load 每日 token 消耗 map. 无/损坏 → {}.
 * @param {string} [statePath]
 * @returns {Record<string, number>}
 */
export function loadTokenSpend(statePath = defaultPath()) {
  const s = load(statePath);
  const m = s && s.tokenSpend;
  return m && typeof m === "object" ? m : {};
}

/**
 * P71: save 每日 token 消耗. 走 patchState 不破坏其它字段.
 * @param {Record<string, number>} spendMap
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveTokenSpend(spendMap: any, statePath = defaultPath()) {
  return patchState((next: any) => {
    next.tokenSpend = spendMap || {};
  }, statePath);
}

/**
 * P71: load token 预算配置. 无/损坏 → 默认值 (dailyLimit=0 不限制, mode=warn).
 * @param {string} [statePath]
 * @returns {{dailyLimit: number, mode: "warn"|"block"}}
 */
export function loadTokenBudgetConfig(statePath = defaultPath()) {
  const s = load(statePath);
  const c = s && s.tokenBudgetConfig;
  const dailyLimit = c && typeof c.dailyLimit === "number" ? c.dailyLimit : 0;
  const mode =
    c && (c.mode === "warn" || c.mode === "block") ? c.mode : "warn";
  return { dailyLimit, mode };
}

/**
 * P71: save token 预算配置.
 * @param {{dailyLimit: number, mode: "warn"|"block"}} cfg
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveTokenBudgetConfig(cfg: any, statePath = defaultPath()) {
  return patchState((next: any) => {
    next.tokenBudgetConfig = cfg || {};
  }, statePath);
}

/**
 * P3-14: load 助手长期记忆. 无/损坏 → [].
 * @param {string} [statePath]
 * @returns {Array<{id: string, text: string, createdAt: number}>}
 */
export function loadAssistantMemory(statePath = defaultPath()) {
  const s = load(statePath);
  const m = s && s.assistantMemory;
  return Array.isArray(m) ? m : [];
}

/**
 * P3-14: save 助手长期记忆. 走 patchState 不破坏其它字段.
 * @param {Array<object>} items
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAssistantMemory(items: any, statePath = defaultPath()) {
  return patchState((next: any) => {
    next.assistantMemory = Array.isArray(items) ? items : [];
  }, statePath);
}

/**
 * P3-12: load 助手会话持久化备份. 无/损坏 → { threads: [], activeId: null }.
 * @param {string} [statePath]
 * @returns {{threads: Array<object>, activeId: string|null}}
 */
export function loadAssistantThreads(statePath = defaultPath()) {
  const s = load(statePath);
  const t = s && s.assistantThreads;
  if (t && typeof t === "object" && Array.isArray(t.threads)) {
    return { threads: t.threads, activeId: typeof t.activeId === "string" ? t.activeId : null };
  }
  return { threads: [], activeId: null };
}

/**
 * P3-12: save 助手会话持久化备份 (会话数据也进 state.json, 跨重启更可靠).
 * @param {{threads: Array<object>, activeId: string|null}} data
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveAssistantThreads(data: any, statePath = defaultPath()) {
  return patchState((next: any) => {
    next.assistantThreads = data && typeof data === "object" ? data : { threads: [], activeId: null };
  }, statePath);
}

/**
 * I2 v1: load watchlist (pinned apps).
 * I2 v2: 支持 type=app|keyword, ref 为统一主键.
 * Old state.json without watchlist field → []. 兼容老数据 (appName → type:app).
 * v3.4: fund/metal watch 类型已随投资模块移除, 老 state.json 里的该类条目
 * 在 load 时被 normalize 丢弃.
 * @returns {Array<object>}
 */
export function normalizeWatchlistItem(w: any) {
  if (!w || typeof w !== "object") return null;
  const addedAt = typeof w.addedAt === "number" ? w.addedAt : 0;
  if (typeof w.appName === "string" && w.appName.length > 0) {
    return {
      type: "app",
      ref: w.appName,
      addedAt,
      lastNotifiedVersion:
        typeof w.lastNotifiedVersion === "string"
          ? w.lastNotifiedVersion
          : null,
    };
  }
  const type = w.type;
  const ref = w.ref;
  if (typeof type !== "string" || typeof ref !== "string" || ref.length === 0) {
    return null;
  }
  if (type === "app") {
    return {
      type: "app",
      ref,
      addedAt,
      lastNotifiedVersion:
        typeof w.lastNotifiedVersion === "string"
          ? w.lastNotifiedVersion
          : null,
    };
  }
  if (type === "keyword") {
    return {
      type: "keyword",
      ref,
      addedAt,
      lastMatchKey: typeof w.lastMatchKey === "string" ? w.lastMatchKey : null,
    };
  }
  return null;
}

export function watchlistItemKey(item: any) {
  if (!item) return "";
  const type = item.type || "app";
  const ref = item.ref || item.appName || "";
  return `${type}:${ref}`;
}

export function loadWatchlist(statePath = defaultPath()) {
  try {
    const s = load(statePath);
    const wl = s && Array.isArray(s.watchlist) ? s.watchlist : [];
    return wl.map(normalizeWatchlistItem).filter(Boolean);
  } catch {
    return [];
  }
}

// ─── Task 15: Overview AI summary cache ────────────────────────
//
// 用途: overview 页 AI 洞察 24h 内命中缓存直接返. 字段: { text, fetchedAt }.
// 走 PRESERVE_FIELDS 自动保留.

export function loadOverviewCache(statePath = defaultPath()) {
  const s = load(statePath);
  const c = s && s.overviewCache;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  if (typeof c.text !== "string" || typeof c.fetchedAt !== "number") {
    return null;
  }
  return { text: c.text, fetchedAt: c.fetchedAt };
}

export function saveOverviewCache(entry: any, statePath = defaultPath()) {
  if (
    !entry ||
    typeof entry !== "object" ||
    typeof entry.text !== "string" ||
    typeof entry.fetchedAt !== "number"
  ) {
    throw new TypeError(
      "saveOverviewCache: entry must be {text: string, fetchedAt: number}",
    );
  }
  return patchState((next: any) => {
    next.overviewCache = { text: entry.text, fetchedAt: entry.fetchedAt };
  }, statePath);
}

/**
 * I2 v1: save watchlist, 自动保留 PRESERVE_FIELDS.
 * @param {Array<object>} list
 * @param {string} [statePath]
 * @returns {object} 写完后的完整 state
 */
export function saveWatchlist(list: any, statePath = defaultPath()) {
  const safe = (Array.isArray(list) ? list : [])
    .map(normalizeWatchlistItem)
    .filter(Boolean);
  return patchState((next: any) => {
    next.watchlist = safe;
  }, statePath);
}

module.exports = {
  load,
  saveAll,
  saveOne,
  markNotified,
  defaultPath,
  initStateStorePaths,
  migrateLegacyStateIfNeeded,
  SCHEMA_VERSION,
  writeAtomic, // 暴露给同进程的 news-store 等复用 (跟 saveAll 一致 atomic)
  patchState, // 公共 patch 范式, 给 news-store 等使用
  // Phase 27
  isMuteActive,
  cleanExpiredMutes,
  getMutes,
  setMute,
  clearMute,
  // Phase 29
  loadLastOpened,
  saveLastOpened,
  // Phase A (App Categorization)
  loadActiveCategory,
  saveActiveCategory,
  // AI 任务总结缓存 (重做版)
  TASK_SUMMARIES_GC_DAYS,
  cleanExpiredTaskSummaries,
  loadTaskSummaries,
  saveTaskSummary,
  loadAISessionsConfig,
  saveAISessionsConfig,
  // AI 配额快照
  loadAiUsageSnapshot,
  saveAiUsageSnapshot,
  // AI 配额快照 v2 (多 provider)
  loadAiUsageSnapshotProvider,
  saveAiUsageSnapshotProvider,
  // AI 配额历史 (sparkline 用)
  USAGE_HISTORY_GC_DAYS,
  USAGE_HISTORY_MAX_DAYS,
  cleanExpiredUsageHistory,
  loadAiUsageHistory,
  appendAiUsageHistoryDay,
  // AI 配额历史 v2 (多 provider)
  loadAiUsageHistoryProvider,
  appendAiUsageHistoryDayProvider,
  // Step B: LLM classify cache 持久化
  loadLLMClassifyCache,
  saveLLMClassifyCache,
  // Phase Q8: state.json corruption self-recovery
  StateCorruptedError,
  loadOrRecover,
  getLastRecoveryEvent,
  _setStatePathForTest,
  // Phase I5: daily digest sub-state
  saveDailyDigest,
  loadDailyDigest,
  // v3.0 alpha: daily digest 完整配置 (含模块订阅 + LLM 改写)
  saveDailyDigestConfig,
  loadDailyDigestConfig,
  // v3.0 beta: briefing snapshot 持久化 + 读
  saveBriefingSnapshot,
  loadBriefingSnapshot,
  // v3.1: 早报新数据源 — GitHub 收录 ingest + 微博热搜快照落盘
  saveGithubReleasesDigest,
  saveWechatHotSnapshot,
  // v3.2: CLI 包扫描结果
  saveCliPackages,
  // Phase v1: tray menu prefs
  loadTrayMenuPrefs,
  saveTrayMenuPrefs,
  // 2026-06-23: Phase Q1 v2 — 启动耗时历史 (cap 20)
  loadStartupSamples,
  saveStartupSamples,
  // A8: AI 反馈样本
  loadAiFeedback,
  saveAiFeedback,
  // P71: token 预算
  loadTokenSpend,
  saveTokenSpend,
  loadTokenBudgetConfig,
  saveTokenBudgetConfig,
  // P3-14: 助手长期记忆
  loadAssistantMemory,
  saveAssistantMemory,
  // P3-12: 助手会话持久化备份
  loadAssistantThreads,
  saveAssistantThreads,
  // I2 v1: watchlist
  loadWatchlist,
  saveWatchlist,
  normalizeWatchlistItem,
  watchlistItemKey,
  // Task 15: Overview AI summary cache
  loadOverviewCache,
  saveOverviewCache,
  // ON: release notes onboarding — 用户最近一次看完 release notes 的版本
  getLastSeenRelease,
  setLastSeenRelease,
  // I6 v2: wechat-hot 已读词
  loadWechatHotRead,
  saveWechatHotRead,
  // A7: AI prompt 模板化
  loadAiPrompts,
  saveAiPrompts,
  loadUpgradeAdviceCache,
  loadUpgradeAdviceEntry,
  saveUpgradeAdviceEntry,
  loadChangelogSummaryCache,
  loadChangelogSummaryEntry,
  saveChangelogSummaryEntry,
  loadAiUsageAlertPrefs,
  saveAiUsageAlertPrefs,
  // A3: 搜索索引注入
  setSearchIndex,
  // P-N: HomeGrid 落点 (active_nav)
  loadLastActiveNav,
  saveLastActiveNav,
};
