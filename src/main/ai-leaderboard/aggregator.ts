/**
 * src/main/ai-leaderboard/aggregator.ts
 *
 * 聚合入口 getLeaderboard(opts)：分派 fetcher → 磁盘缓存 → 合并 → 兜底链 → 排名 → 返回 BoardResult。
 *
 * 兜底链语义（单源失败不影响其它源，全失败回退 sample）：
 *   Arena(某 board) 失败 → GitHub raw Arena → 该 board 留空
 *   AA 失败           → GitHub raw AA     → aa 维度标 'none'
 *   Arena + AA 全失败 → OpenRouter 目录    → 仅骨架（无分数）
 *   全失败            → sample.json        → source:'sample' 徽标
 *
 * 保证始终返回 { ok:true, ... BoardResult }（最坏 = sample）。
 */

import { CATEGORY_META, DIMENSION_META, SOURCE, ATTRIBUTION } from "./types";
import { mergeModelSlices } from "./normalize";
import * as arenaFetcher from "./fetcher-arena";
import * as aaFetcher from "./fetcher-aa";
import * as openrouterFetcher from "./fetcher-openrouter";
import * as livebenchFetcher from "./fetcher-livebench";
import * as modelsDevFetcher from "./fetcher-models-dev";
import * as huggingfaceFetcher from "./fetcher-huggingface";
import { getSampleModels } from "./sample";
import { sortModels, filterByVendor, filterBySearch } from "./ranking";
import { cacheKey, readCache, readLatestCache, writeCache, isStale } from "./cache";
import { acquire, budget } from "./rate-limiter";
import { getPreviousArenaRanks, computeRankDelta, getArenaRankSeriesMap } from "./history";
import { logFetchError } from "./log";

const ARENA_TTL = 24 * 60 * 60 * 1000;
const AA_TTL = 24 * 60 * 60 * 1000;
// ponytail: MD 数据每日一次 (上游 commit 频率). 与 ARENA / AA 同 TTL 即可, 不需要更短刷新.
const MD_TTL = 24 * 60 * 60 * 1000;
const OR_TTL = 6 * 60 * 60 * 1000;
const LB_TTL = 6 * 60 * 60 * 1000; // LiveBench 静态 CSV, 6h 足够 (官方月度)
// ponytail: HF 跟 MD 同档 24h 即可. downloads/likes 变化频率不算高 (一周内数量级
// 翻倍已是头部模型爆款), 不需要更短刷新. 匿名限频 ~1000/h 拉 top 5000 一次 ~5s.
const HF_TTL = 24 * 60 * 60 * 1000;

/**
 * 数据源注册表 — 新增源只在这里加一条，聚合逻辑（拉取/归一/合并/署名/覆盖率）零改动。
 *
 * 顺序 = mergeModelSlices 合并优先级（arena 分数最权威 → 补全层垫底），调整前先跑
 * tests/ai-leaderboard/main.test.ts 的合并/兜底链断言。
 */
type SourceRegistryEntry = {
  /** sources 白名单键 / sourcesOut 键 / models 切片键，三者同名 */
  key: string;
  fetcher: { fetch: (_opts: any) => Promise<any>; normalize: (_raw: any) => any[] };
  /** 磁盘缓存 source 段 */
  cacheSource: string;
  /** 磁盘缓存 board 段；arena 带 all-v11 版本后缀 — 升 v12 时只改这里（旧当日缓存自然作废） */
  cacheBoard: string;
  ttl: number;
  /** ATTRIBUTION 键（sourcesOut[key] === LIVE 时追加署名） */
  attributionKey: string;
  /** 元数据/补全层（modelsdev/huggingface）：归一化失败只 log 不进 errors（不标脏整板） */
  isMetadataLayer?: boolean;
  /** 设置后拉取前先 acquire 令牌；耗尽时只用 stale 缓存不再打上游（AA 1000/日 额度） */
  tokenBudget?: string;
  /** 源切片覆盖率判定（数据健康看板） */
  coverage: (_it: any) => boolean;
};

const SOURCE_REGISTRY: SourceRegistryEntry[] = [
  {
    key: "arena",
    fetcher: arenaFetcher,
    cacheSource: "arena",
    cacheBoard: "all-v11",
    ttl: ARENA_TTL,
    attributionKey: "arena-snapshot",
    coverage: (it: any) => it.arena && Object.keys(it.arena).length > 0,
  },
  {
    key: "aa",
    fetcher: aaFetcher,
    cacheSource: "artificial-analysis",
    cacheBoard: "llms",
    ttl: AA_TTL,
    attributionKey: "artificial-analysis",
    tokenBudget: "artificial-analysis",
    coverage: (it: any) => it.aa && typeof it.aa === "object",
  },
  {
    key: "openrouter",
    fetcher: openrouterFetcher,
    cacheSource: "openrouter",
    cacheBoard: "models",
    ttl: OR_TTL,
    attributionKey: "openrouter",
    coverage: (it: any) => it.openrouter && typeof it.openrouter === "object",
  },
  {
    key: "livebench",
    fetcher: livebenchFetcher,
    cacheSource: "livebench",
    cacheBoard: "table",
    ttl: LB_TTL,
    attributionKey: "livebench",
    coverage: (it: any) => it.livebench && typeof it.livebench === "object",
  },
  {
    key: "modelsdev",
    fetcher: modelsDevFetcher,
    cacheSource: "models-dev",
    cacheBoard: "directory",
    ttl: MD_TTL,
    attributionKey: "models-dev",
    isMetadataLayer: true,
    coverage: (it: any) => it.modelsdev && typeof it.modelsdev === "object",
  },
  {
    key: "huggingface",
    fetcher: huggingfaceFetcher,
    cacheSource: "huggingface",
    cacheBoard: "top",
    ttl: HF_TTL,
    attributionKey: "huggingface",
    isMetadataLayer: true,
    coverage: (it: any) => it.huggingface && typeof it.huggingface === "object",
  },
];

export const SOURCE_KEYS = SOURCE_REGISTRY.map((e) => e.key);
const DEFAULT_SOURCES: Record<string, boolean> = Object.fromEntries(
  SOURCE_KEYS.map((key) => [key, true]),
);

// 每 getLeaderboard 顶部重置 — module 级, 跨 source 共享, 同 source 在一次调用内只记一次.
let _errors: { source: string; message: string; ts: string }[] = [];

function _resetErrors() {
  _errors = [];
}

function _recordError(source: string, err: any) {
  // ponytail: 同 source 在一次 getLeaderboard 调用里只记一次, 避免重复堆叠
  if (_errors.some((e: any) => e.source === source)) return;
  const msg = (err && err.message) || String(err);
  _errors.push({ source, message: msg, ts: new Date().toISOString() });
}

function _lastErrorFor(source: string): { source: string; message: string; ts: string } | null {
  return _errors.find((e: any) => e.source === source) || null;
}

function _today(): string {
  return new Date().toISOString().slice(0, 10);
}

// ponytail: in-flight 去重 — renderer 超时重试 / scheduler / 多视角并发共享同一 fetch，
// 避免对上游（尤其 datasets-server 限流敏感）重复打请求。
const _inflightRaws = new Map<string, Promise<{ ok: boolean; data?: any; error?: string }>>();

function fetchRawDedup(fetcher: any, key: string, cacheSource: string): Promise<{ ok: boolean; data?: any; error?: string }> {
  const existing = _inflightRaws.get(key);
  if (existing) return existing;
  const p = (async (): Promise<{ ok: boolean; data?: any; error?: string }> => {
    try {
      const res = await fetcher.fetch({});
      if (res && res.ok && res.data) {
        writeCache(key, res.data);
        _fireRawRefreshed(cacheSource);
        return { ok: true, data: res.data };
      }
      if (res && res.ok === false) {
        _recordError(cacheSource, new Error(res.error || `${cacheSource} request failed`));
      } else {
        _recordError(cacheSource, new Error(`${cacheSource} returned an empty payload`));
      }
      return { ok: false, error: (res && res.error) || `${cacheSource} returned an empty payload` };
    } catch (err: any) {
      logFetchError(`agg:${cacheSource}`, err);
      _recordError(cacheSource, err);
      return { ok: false, error: (err && err.message) || String(err) };
    } finally {
      _inflightRaws.delete(key);
    }
  })();
  _inflightRaws.set(key, p);
  return p;
}

/** @internal — 测试用：清空 in-flight 去重表（SWR 挂起用例会遗留 pending promise）。 */
export function __resetInflightForTest() {
  _inflightRaws.clear();
}

// ── 刷新完成事件 ──
// ponytail: SWR 把过期缓存立即交给 UI 后，后台刷新写完缓存 renderer 并不知情。
// IPC 层订阅此事件推送给 renderer 静默重取，用户无需手动点刷新。
type RawRefreshListener = (_source: string) => void;
const _refreshListeners = new Set<RawRefreshListener>();

export function onRawRefreshed(cb: RawRefreshListener): () => void {
  _refreshListeners.add(cb);
  return () => {
    _refreshListeners.delete(cb);
  };
}

function _fireRawRefreshed(source: string) {
  for (const cb of _refreshListeners) {
    try {
      cb(source);
    } catch {
      /* 单个监听者异常不阻塞其它 */
    }
  }
}

/**
 * 取某源原始 payload（带磁盘缓存 + 过期 stale 回退）。
 * @returns {{raw:object|null, stale:boolean, fromCache:boolean, error:{message:string,ts:string}|null}}
 */
async function getBoardRaw(
  fetcher: any,
  cacheSource: string,
  cacheBoard: string,
  ttl: number,
  force: boolean,
  allowFetch = true,
): Promise<any> {
  const key = cacheKey(cacheSource, cacheBoard, _today());
  let staleRaw: any;
  if (!force) {
    const c = readCache(key);
    if (c && !isStale(c.fetchedAt, ttl)) {
      return { raw: c.data, stale: false, fromCache: true, error: null };
    }
    if (c) {
      // 过期但存在：先作为 stale 回退候选
      staleRaw = c.data;
    }
  }

  // AA 令牌耗尽时不要因为 stale cache 再次触发真实请求；仍然优先把最近缓存交给 UI。
  if (!allowFetch) {
    const cached = readCache(key) || readLatestCache(cacheSource, cacheBoard);
    if (cached) {
      return { raw: cached.data, stale: true, fromCache: true, error: _lastErrorFor(cacheSource) };
    }
    return { raw: null, stale: false, fromCache: false, error: _lastErrorFor(cacheSource) };
  }

  // ponytail: stale-while-revalidate — 有过期缓存时立即把数据交给 UI（标 stale），
  // 后台去重刷新写缓存供下次/其它视角。避免上游慢时（datasets-server 间歇挂起 45s+）
  // 每次冷启动都阻塞 1-2 分钟空转。force=用户显式刷新仍阻塞等真实拉取。
  if (typeof staleRaw !== "undefined") {
    void fetchRawDedup(fetcher, key, cacheSource);
    return { raw: staleRaw, stale: true, fromCache: true, error: _lastErrorFor(cacheSource) };
  }

  const res = await fetchRawDedup(fetcher, key, cacheSource);
  if (res.ok) {
    return { raw: res.data, stale: false, fromCache: false, error: null };
  }
  // 实时失败：优先用今日过期缓存，再跨日找最近一份，避免新日首次失败直接掉 sample
  const c2 = readCache(key);
  if (c2) return { raw: c2.data, stale: true, fromCache: true, error: _lastErrorFor(cacheSource) };
  const latest = readLatestCache(cacheSource, cacheBoard);
  if (latest) return { raw: latest.data, stale: true, fromCache: true, error: _lastErrorFor(cacheSource) };
  return { raw: null, stale: false, fromCache: false, error: _lastErrorFor(cacheSource) };
}

function normalizeSlice(fetcher: any, wrap: any, source: string, tolerant = false): any[] {
  if (!wrap || !wrap.raw) return [];
  try {
    const result = fetcher.normalize(wrap.raw);
    if (!Array.isArray(result)) throw new Error(`${source} returned a non-array normalized payload`);
    return result;
  } catch (err: any) {
    logFetchError(`agg:${source}:normalize`, err);
    // ponytail: 补全层（MD/HF）归一化失败只 log — 不进 errors 数组，避免上游 schema
    // 漂移时把整板标脏；主源仍严格记录（errors 会透传 UI 健康提示）。
    if (!tolerant) _recordError(source, err);
    return [];
  }
}

/** 模型是否与所选 category 匹配（按 board 存在性或 category 字段）。 */
export function matchesCategory(item: any, category: string): boolean {
  const board = (CATEGORY_META[category] && CATEGORY_META[category].board) || "text";
  if (item.arena && item.arena[board]) return true;
  if (item.category === category) return true;
  return false;
}

/**
 * 聚合入口。
 * @param opts
 * @returns {Promise<object>} BoardResult
 */
export async function getLeaderboard(opts: any = {}): Promise<any> {
  _resetErrors();
  const category = CATEGORY_META[opts.category] ? opts.category : "llm";
  const dimension = DIMENSION_META[opts.dimension] ? opts.dimension : "elo";
  const vendor = opts.vendor && opts.vendor !== "all" ? opts.vendor : "all";
  const sortDir = opts.sortDir === "asc" ? "asc" : "desc";
  const search = opts.search || "";
  const force = Boolean(opts.force);

  // ponytail: 独立数据源管控 — caller 传 sources 白名单, 默认仍拉全源(向后兼容).
  // renderer 按 view 决定拉哪些: arena tab 只要 arena+or 兜底, AA tab 只要 aa+or, LB tab 只要 lb+or.
  // 有 sources 时它是严格白名单：只有显式 true 才拉取。旧调用未传 sources
  // 时仍保持全源默认，避免把 renderer 的视角切换误判成全量请求。
  const hasSourceFilter = Boolean(opts.sources && typeof opts.sources === "object");
  const sources = hasSourceFilter
    ? Object.fromEntries(SOURCE_KEYS.map((key) => [key, opts.sources[key] === true]))
    : { ...DEFAULT_SOURCES };
  const need = (k: string) => sources[k] === true;

  // ponytail: 限流（原 P1 修正, 泛化到注册表 tokenBudget 字段）—
  //   仅当磁盘缓存「未命中 / 已过期(stale)」或显式 force 刷新时，才消耗令牌去拉；
  //   命中新鲜缓存的纯浏览路径不消耗 AA 令牌，避免重度用户因切换/浏览烧光 1000/日额度。
  //   令牌耗尽时本 tick 不真正打上游（force=false + allowFetch=false，仅用 stale 缓存），
  //   兜底链行为不变。
  function prepareTokenBudget(
    entry: SourceRegistryEntry,
    reqForce: boolean,
  ): { force: boolean; allowFetch: boolean } {
    if (!entry.tokenBudget) return { force: reqForce, allowFetch: true };
    const cached = readCache(cacheKey(entry.cacheSource, entry.cacheBoard, _today()));
    const fresh = Boolean(cached) && !isStale(cached!.fetchedAt, entry.ttl);
    const needFetch = reqForce || !fresh;
    if (!needFetch) return { force: false, allowFetch: true };
    const got = acquire(entry.tokenBudget);
    if (!got) _recordError(entry.cacheSource, new Error("daily request budget exhausted"));
    return { force: got, allowFetch: got };
  }

  // ponytail: 按注册表顺序拉取 caller 要的源。openrouter 作为通用兜底层, 任何 view 都拉 (便宜).
  const planned = SOURCE_REGISTRY.filter((e: SourceRegistryEntry) => need(e.key));
  const wraps = new Map<string, any>();
  await Promise.all(
    planned.map(async (entry: SourceRegistryEntry) => {
      const { force: entryForce, allowFetch } = prepareTokenBudget(entry, force);
      wraps.set(
        entry.key,
        await getBoardRaw(entry.fetcher, entry.cacheSource, entry.cacheBoard, entry.ttl, entryForce, allowFetch),
      );
    }),
  );
  const wrapFor = (key: string): any =>
    wraps.get(key) || { raw: null, stale: false, fromCache: false };

  // ponytail: 诊断 log — 排查 video board 空数据根因
  console.warn("[agg-diag]", JSON.stringify({ cat: opts.category, dim: opts.dimension, srcOpts: sources, arenaRaw: !!wrapFor("arena").raw, arenaStale: wrapFor("arena").stale, arenaFromCache: wrapFor("arena").fromCache, orRaw: !!wrapFor("openrouter").raw }));

  // 归一化（含补全层宽容模式）→ live/none 判定
  const modelsByKey: Record<string, any[]> = {};
  const sourcesOut: Record<string, string> = {};
  for (const entry of SOURCE_REGISTRY) {
    modelsByKey[entry.key] = normalizeSlice(
      entry.fetcher,
      wrapFor(entry.key),
      entry.cacheSource,
      Boolean(entry.isMetadataLayer),
    );
    sourcesOut[entry.key] = modelsByKey[entry.key].length ? SOURCE.LIVE : SOURCE.NONE;
  }

  // 上游 Arena 快照的真实数据截止日期（boards[*].meta.last_updated），透传给前端展示。
  const arenaRaw: any = wrapFor("arena").raw;
  const arenaLastUpdated =
    arenaRaw && typeof arenaRaw.lastUpdated === "string" ? arenaRaw.lastUpdated : null;

  // ponytail: 兜底策略 — caller 没要的源永远不拉. 主源全失败时, 用 sample 兜底.
  // 注意: 拉到的源里只要有数据就够, 不强制要求 caller 列的每个源都活.
  const sliceList = SOURCE_REGISTRY.map((e) => modelsByKey[e.key]).filter(
    (arr: any[]) => arr.length > 0,
  );
  let items: any[];
  if (sliceList.length === 0) {
    // 所有源都空 (caller 列的 + 兜底) → sample
    items = getSampleModels();
    for (const entry of SOURCE_REGISTRY) sourcesOut[entry.key] = SOURCE.SAMPLE;
  } else {
    items = mergeModelSlices(sliceList);
  }

  // 分类筛选 → 排序 → vendor 筛选 → 搜索
  let shown = items.filter((it: any) => matchesCategory(it, category));
  shown = sortModels(shown, dimension, sortDir, category);
  shown = filterByVendor(shown, vendor);
  shown = filterBySearch(shown, search);

  // v3.0: 排名变动 + 排名趋势序列（仅 Arena 维度有意义）
  if (dimension === "elo") {
    const board = (CATEGORY_META[category] && CATEGORY_META[category].board) || "text";
    const prevRanks = getPreviousArenaRanks();
    // 一次扫描多日缓存，构建所有模型当前 board 的排名序列（供 sparkline）。
    const rankSeriesMap = getArenaRankSeriesMap(14);
    shown = shown.map((it: any, idx: any) => {
      const arenaSlice = it.arena && it.arena[board];
      if (!arenaSlice || typeof arenaSlice.score !== "number") return it;
      const currentRank = idx + 1;
      const { delta, isNew } = computeRankDelta(it.id, board, currentRank, prevRanks);
      const boardSeries =
        rankSeriesMap.get(it.id) && (rankSeriesMap.get(it.id) as any).get(board)
          ? (rankSeriesMap.get(it.id) as any).get(board)
          : null;
      return { ...it, rankDelta: delta, isNew, rankSeries: boardSeries };
    });
  }

  // v2.83: 每源切片覆盖率 — 数据健康看板用
  // (基于筛选后, 用户当前看到的列表计算; 判定式来自注册表 coverage 字段)
  const sourceCoverage: Record<string, number> = {};
  for (const entry of SOURCE_REGISTRY) {
    sourceCoverage[entry.key] = shown.filter((it: any) => entry.coverage(it)).length;
  }

  // 是否整页 sample（决定页头「示例」徽标）
  // lb_* 维度看 livebench source, AA 维度看 aa source, ELO 看 arena source
  const isLbDim = typeof dimension === "string" && dimension.startsWith("lb_");
  const isSample = isLbDim
    ? sourcesOut.livebench === SOURCE.SAMPLE
    : dimension === "elo"
      ? sourcesOut.arena === SOURCE.SAMPLE
      : sourcesOut.aa === SOURCE.SAMPLE;

  // 署名清单（AA 强制；sample 态显式说明）
  const attribution: any[] = [];
  for (const entry of SOURCE_REGISTRY) {
    if (sourcesOut[entry.key] === SOURCE.LIVE) attribution.push(ATTRIBUTION[entry.attributionKey]);
  }
  if (
    sourcesOut.arena === SOURCE.SAMPLE ||
    sourcesOut.aa === SOURCE.SAMPLE ||
    sourcesOut.livebench === SOURCE.SAMPLE
  ) {
    attribution.push(ATTRIBUTION["sample"]);
  }

  const selectedWraps = planned.map((e) => wraps.get(e.key)).filter(Boolean);

  return {
    ok: true,
    category,
    dimension,
    vendor,
    items: shown,
    sources: sourcesOut,
    sourceCoverage,
    attribution,
    count: shown.length,
    stale: selectedWraps.some((wrap: any) => wrap.stale),
    fromCache: selectedWraps.length > 0 && selectedWraps.every((wrap: any) => wrap.fromCache),
    isSample,
    lastUpdated: arenaLastUpdated,
    fetchedAt: new Date().toISOString(),
    rateBudget: { aa: budget("artificial-analysis") },
    errors: [..._errors],
  };
}

