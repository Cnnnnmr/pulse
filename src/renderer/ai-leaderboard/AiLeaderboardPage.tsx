/**
 * src/renderer/ai-leaderboard/AiLeaderboardPage.tsx
 *
 * v3.1 布局对齐 ai-leaderboard-redesign-preview
 */
import { useEffect, useState } from "preact/hooks";
import { FeatureHeader } from "../components/FeatureHeader.tsx";
import {
  loading,
  error,
  attribution,
  hasSampleSource,
  fetchedAt,
  sourceDate,
  stale,
  fromCache,
  searchQuery,
  clearSearchQuery,
  getDisplayed,
  refresh,
  activeView,
  activeBoard,
  activeAgentDim,
  activeDim,
  activeLB,
  compareList,
  sortKey,
  items,
  licenseFilter,
  setLicenseFilter,
  columnValue,
  setView,
} from "./aiLeaderboardStore.ts";
import { ARENA_BOARDS, ARENA_BOARD_KEYS, ARENA_CATEGORIES, uiCategoryOfBoard, AA_DIMENSIONS, LIVE_DIMENSIONS, HF_DIMENSIONS, SORT_COLUMN_LABELS, VENDOR_META, AA_METHODOLOGY_VERSION } from "./types.ts";
import { fmtClock, fmtDate, licenseKind } from "./format.ts";
import { tableToMarkdown, copyToClipboard } from "./exportMarkdown.ts";
import { rowsToCsv } from "./exportCsv.ts";
import { api } from "../api.ts";
import { LeaderboardFilterBar } from "./LeaderboardFilterBar.tsx";
import { LeaderboardReadingRail } from "./LeaderboardReadingRail.tsx";
import { LeaderboardTable } from "./LeaderboardTable.tsx";
import { ValueScatter } from "./ValueScatter.tsx";
import { ArenaBubbleChart } from "./ArenaBubbleChart.tsx";
import { ComparePanel } from "./ComparePanel.tsx";
import { AIAnalysisPanel } from "./AIAnalysisPanel.tsx";
import { ModelDetailDrawer } from "./ModelDetailDrawer.tsx";
import { AttributionFooter } from "./AttributionFooter.tsx";
import { LoadingState, ErrorState, EmptyState } from "./states.tsx";
import { TopPodium } from "./TopPodium.tsx";
import { BoardHealthCard } from "./BoardHealthCard.tsx";

/**
 * 当前视图导出 CSV 的列定义（顺序匹配 LeaderboardTable 的列头）。
 * 2026-07-22 P0：与表格同构，不重写取值逻辑 —— 由 handleExportCsv 用 columnValue() 取数。
 */
function csvColumnsForView(view: string) {
  if (view === "arena") {
    return [
      { key: "elo", header: "ELO" },
      { key: "ci", header: "CI" },
      { key: "votes", header: "票数" },
      { key: "context", header: "上下文" },
    ];
  }
  if (view === "livebench") {
    return [
      { key: "lb_overall", header: "Overall" },
      { key: "lb_coding", header: "Coding" },
      { key: "lb_language", header: "Language" },
      { key: "lb_instfollow", header: "指令遵循" },
      // ponytail: v2.79.7+ 加 Reasoning + Math (LB byCategory 5 个全暴露)
      { key: "lb_reasoning", header: "Reasoning" },
      { key: "lb_math", header: "Math" },
      { key: "lb_cost", header: "$/成功" },
    ];
  }
  return [
    { key: "intelligence", header: "智能" },
    { key: "coding", header: "代码" },
    { key: "agentic", header: "Agent" },
    { key: "speed", header: "速度" },
    { key: "price", header: "输出价" },
    { key: "inputPrice", header: "输入价" },
    { key: "costPerTask", header: "Cost/Task" },
    { key: "context", header: "上下文" },
  ];
}

/**
 * 按许可筛选却无结果时的空状态提示。
 * 说明当前榜单无该类模型，并列出具该类模型的其它 Arena board（含数量），避免误以为是故障。
 */
function LicenseEmptyHint({
  kind,
  counts,
  boardLabel,
  arenaView,
  onClear,
}: {
  kind: string;
  counts: Record<string, number>;
  boardLabel: string;
  arenaView: boolean;
  onClear: () => void;
}) {
  const label = kind === "open" ? "开源权重" : "闭源";
  const boards = ARENA_BOARD_KEYS
    .map((bk) => ({ meta: ARENA_BOARDS[bk as keyof typeof ARENA_BOARDS], n: counts[bk] || 0 }))
    .filter((x) => x.n > 0);
  const boardText = boards.length
    ? boards.map((x) => `${x.meta.label}(${x.n})`).join("、")
    : null;
  return (
    <div class="ai-lb-state ai-lb-state--empty" role="status">
      <div class="ai-lb-state-icon" aria-hidden="true">∅</div>
      <p class="ai-lb-state-text">
        {arenaView ? `当前「${boardLabel}」榜无「${label}」模型` : `当前视图下无「${label}」模型`}
      </p>
      <p class="ai-lb-state-sub">
        {boardText
          ? `「${label}」模型分布在：${boardText}。可切换到对应榜单，或清除筛选查看全部。`
          : "本快照中暂无该许可类型的模型，可清除筛选查看全部。"}
      </p>
      <button type="button" class="ai-lb-btn ai-lb-btn--ghost" onClick={onClear}>
        清除许可筛选
      </button>
    </div>
  );
}

export function AiLeaderboardPage() {
  const rows = getDisplayed();
  const view = activeView.value;

  const [animate, setAnimate] = useState(true);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAnimate(false), 450);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (compareList.value.length === 0) setAnalysisOpen(false);
    // ponytail: compareList 是 @preact/signals — lint 无法追踪 .value 依赖, 关闭面板由 signal 订阅驱动
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compareList.value.length]);

  async function handleCopyTable() {
    const md = tableToMarkdown({ rows, view, board: activeBoard.value });
    const ok = await copyToClipboard(md);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleExportCsv() {
    if (!rows.length || exporting) return;
    setExporting(true);
    try {
      const cols = csvColumnsForView(view);
      const dataRows = rows.map((m, i) => {
        const o: Record<string, unknown> = {
          rank: i + 1,
          model: m.name,
          vendor:
            (VENDOR_META[m.vendor as keyof typeof VENDOR_META] || {}).label ||
            m.vendor,
        };
        for (const c of cols) {
          o[c.key] = columnValue(m, view, c.key);
        }
        return o;
      });
      const csv = rowsToCsv({
        rows: dataRows,
        columns: [
          { key: "rank", header: "排名" },
          { key: "model", header: "模型" },
          { key: "vendor", header: "厂商" },
          ...cols,
        ],
      });
      const sub =
        view === "arena"
          ? activeBoard.value
          : view === "livebench"
            ? activeLB.value
            : activeDim.value;
      const today = new Date().toISOString().slice(0, 10);
      const filenameSuggestion = `ai-榜单_${view}_${sub}_${today}.csv`;
      // ponytail: 失败 / 取消都静默, finally 总会清 exporting.
      await api.exportLeaderboardCsv({ csv, filenameSuggestion });
    } catch {
      /* 静默 — 与现有设计一致 */
    } finally {
      setExporting(false);
    }
  }

  const sortLabel = sortKey.value && SORT_COLUMN_LABELS[sortKey.value];
  let crumb;
  if (view === "arena") {
    const boardMeta =
      ARENA_BOARDS[activeBoard.value as keyof typeof ARENA_BOARDS] || {};
    const catKey = uiCategoryOfBoard(
      activeBoard.value as keyof typeof ARENA_BOARDS,
    );
    const catMeta = ARENA_CATEGORIES.find((c) => c.key === catKey);
    const catLabel = catMeta ? catMeta.label : "";
    const boardLabel = boardMeta.label || "综合";
    // 二级标签与大类同名时（multimodal/code 单榜）不重复，agent 榜追加选中维度。
    const two = catLabel && catLabel !== boardLabel ? `${catLabel} · ${boardLabel}` : boardLabel;
    crumb = activeBoard.value === "agent"
      ? `${catLabel} · Agent · ${activeAgentDim.value}`
      : `${two} 榜`;
  } else if (view === "livebench") {
    const lbMeta =
      LIVE_DIMENSIONS[activeLB.value as keyof typeof LIVE_DIMENSIONS] || {};
    const sub = sortLabel || lbMeta.label || "Overall";
    crumb = `LiveBench · ${sub}`;
  } else if (view === "huggingface") {
    const hfMeta =
      HF_DIMENSIONS[activeDim.value as keyof typeof HF_DIMENSIONS] || {};
    const sub = sortLabel || hfMeta.label || "Downloads";
    crumb = `HuggingFace · ${sub}`;
  } else {
    const dimMeta =
      AA_DIMENSIONS[activeDim.value as keyof typeof AA_DIMENSIONS] || {};
    const sub = sortLabel || dimMeta.label || "Intelligence Index";
    crumb = `AA · ${sub}`;
  }

  const count = rows.length;
  const clock = fmtClock(fetchedAt.value);
  const isEmpty = !loading.value && !error.value && rows.length === 0;
  const showInitialLoading = loading.value && rows.length === 0;

  // 按许可筛选却无结果：说明当前榜单无该类模型，统计哪些 board 有（给提示用）。
  const licenseActive = licenseFilter.value !== "all";
  const licenseEmpty = licenseActive && isEmpty && items.value.length > 0;
  const boardLabel =
    (ARENA_BOARDS[activeBoard.value as keyof typeof ARENA_BOARDS] || {}).label ||
    "文本";
  const licenseCounts = (() => {
    const counts: Record<string, number> = {};
    for (const it of items.value) {
      if (licenseKind(it.license) !== licenseFilter.value) continue;
      for (const bk of ARENA_BOARD_KEYS) {
        const slice =
          it.arena &&
          it.arena[ARENA_BOARDS[bk as keyof typeof ARENA_BOARDS].key];
        if (slice && typeof slice.score === "number")
          counts[bk] = (counts[bk] || 0) + 1;
      }
    }
    return counts;
  })();
  const sample = hasSampleSource();
  const cacheBacked = Boolean(stale.value || fromCache.value);
  const statusIsCached = !sample && cacheBacked;
  const statusIsLoading = Boolean(loading.value);
  const statusLabel = statusIsLoading ? "更新中" : sample ? "含示例" : statusIsCached ? "缓存" : "实时";
  const scopeNote =
    view === "aa" || view === "livebench"
      ? "仅 LLM"
      : view === "arena" && count > 0 && count <= 15
        ? `仅 Top ${count}`
        : null;

  return (
    <div class={`ai-leaderboard-page${analysisOpen ? " is-analysis-open" : ""}`} data-view={view}>
      <FeatureHeader
        className="ai-leaderboard-header"
        brand={
          <div class="ai-leaderboard-page-header__brand">
            <h1 class="ai-leaderboard-page-header__title">AI 榜单</h1>
            <p class="ai-leaderboard-page-header__sub">多源数据，一个视图</p>
          </div>
        }
      >
        <span
          class={`ai-leaderboard-status-pill${statusIsLoading ? " is-loading" : sample ? " is-sample" : statusIsCached ? " is-cached" : ""}`}
          title={statusIsLoading ? "正在获取榜单数据" : sample ? "部分数据为示例快照" : statusIsCached ? "当前使用缓存快照，可能需要刷新" : "数据来自在线源"}
        >
          <span class="ai-leaderboard-status-pill__dot" aria-hidden="true" />
          {statusLabel}
          {clock ? ` · ${clock}` : ""}
        </span>
      </FeatureHeader>

      <div class="ai-lb-workbench">
        <LeaderboardReadingRail onAnalyze={() => setAnalysisOpen(true)} />

        <main class="ai-lb-main" aria-label="AI 榜单数据工作区">
          <div class="ai-leaderboard-toolbar">
            <LeaderboardFilterBar />
          </div>

          {count > 0 && (
            <div class="ai-lb-status-row" aria-live="polite">
              <div class="ai-lb-status-row__main">
                <span class="ai-leaderboard-summary__dot" aria-hidden="true" />
                <strong>{crumb}</strong>
                <span class="ai-lb-status-row__count"><b>{count}</b> 个模型</span>
                {scopeNote && <span class="ai-lb-status-row__scope">{scopeNote}</span>}
              </div>
              <div class="ai-lb-status-row__actions">
                {cacheBacked && (
                  <span
                    class={`ai-lb-state ai-lb-state--warn ai-lb-status-badge${stale.value ? " is-stale" : ""}`}
                    role="status"
                    title={stale.value ? "数据可能过期，当前使用缓存快照兜底" : "当前使用缓存快照"}
                  >
                    <span class="ai-lb-status-badge__dot" aria-hidden="true" />
                    <span class="ai-lb-state-text">{stale.value ? "数据可能过期" : "缓存快照"}</span>
                  </span>
                )}
                <details class="ai-lb-data-details">
                  <summary aria-label="查看数据状态、来源和方法说明">数据状态</summary>
                  <div class="ai-lb-data-details__panel">
                    <div class="ai-lb-data-details__heading">
                      <strong>数据状态</strong>
                      <span>
                        {sourceDate.value
                          ? `数据截至 ${fmtDate(sourceDate.value)}`
                          : fetchedAt.value
                            ? view === "aa"
                              ? `数据快照（引用日）：${fmtDate(fetchedAt.value)}`
                              : `更新于 ${fmtDate(fetchedAt.value)}`
                            : "暂无快照时间"}
                      </span>
                    </div>
                    <BoardHealthCard total={count} items={rows} compact />
                    {view === "aa" && (
                      <div class="ai-lb-data-details__method">
                        <div class="ai-lb-data-details__method-title">
                          <strong>AA 方法说明</strong>
                          <span>方法论 {AA_METHODOLOGY_VERSION} · Free tier 口径</span>
                        </div>
                        <p class="ai-leaderboard-summary__note ai-leaderboard-summary__method">
                          Intelligence Index 由 AA 按 9 项评测加权（{AA_METHODOLOGY_VERSION}）得出，Pulse 直接引用、未本地重算；
                          本视图无置信区间（Free tier 未提供）；Cost/Task 取官方 cost_per_task.total_cost；
                          输出价仍展示 token 单价，blended 为 (in+out)/2 估算；数据来自 Free API 分页结果。
                        </p>
                      </div>
                    )}
                    {view === "aa" && (
                      <details class="ai-leaderboard-dim-note" role="note">
                        <summary>
                          <strong>AA 免费维度说明</strong>
                          <span>Commercial 能力维度不在 Free tier</span>
                        </summary>
                        <p class="ai-leaderboard-dim-note__text">
                          AA 的 <strong>Capability Indices（行业能力）</strong>、<strong>Openness Index</strong>
                          与 <strong>多模态 Elo</strong> 为 Commercial 专属维度，Free tier 不暴露。Pulse 当前仅展示
                          免费维度：Intelligence / Coding / Agentic / Speed / Price / Cost·Task。
                        </p>
                        <button
                          type="button"
                          class="ai-leaderboard-dim-note__link"
                          onClick={() => setView("arena")}
                        >
                          多模态（图/视频）评测 → 见 Arena 视角的 图生图 / 文生视频 榜
                        </button>
                      </details>
                    )}
                    <div class="ai-lb-data-details__actions">
                      <button type="button" class="ai-lb-copy-btn" onClick={handleCopyTable}>
                        {copied ? "已复制 ✓" : "复制表格"}
                      </button>
                      <button
                        type="button"
                        class="ai-lb-copy-btn"
                        onClick={handleExportCsv}
                        disabled={exporting}
                        title="导出当前视图当前过滤后模型为 CSV"
                      >
                        {exporting ? "导出中…" : "导出 CSV"}
                      </button>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          )}

          <section
            class="ai-lb-table-region"
            aria-busy={loading.value}
            aria-label={`${crumb || "AI 榜单"}数据表`}
          >
            <div class={`ai-leaderboard-body${animate ? " is-entering" : ""}`}>
              {showInitialLoading && (
                <LoadingState
                  view={view as "arena" | "aa" | "livebench" | "huggingface"}
                />
              )}

              {loading.value && rows.length > 0 && (
                <div class="ai-lb-refresh-progress" role="status" aria-live="polite">
                  <span class="ai-lb-refresh-progress__dot" aria-hidden="true" />
                  正在更新数据，当前表格仍可阅读
                </div>
              )}

              {error.value && rows.length > 0 && (
                <div class="ai-lb-state ai-lb-state--warn" role="alert">
                  <span class="ai-lb-state-icon" aria-hidden="true">!</span>
                  <span class="ai-lb-state-text">更新失败，已保留上次榜单：{error.value}</span>
                  <button type="button" class="ai-lb-btn ai-lb-btn--ghost" onClick={() => refresh()}>
                    重试
                  </button>
                </div>
              )}

              {error.value && rows.length === 0 && (
                <ErrorState message={error.value} onRetry={() => refresh()} />
              )}

              {isEmpty && licenseEmpty ? (
                <LicenseEmptyHint
                  kind={licenseFilter.value}
                  counts={licenseCounts}
                  boardLabel={boardLabel}
                  arenaView={view === "arena"}
                  onClear={() => setLicenseFilter("all")}
                />
              ) : isEmpty ? (
                <EmptyState onRetry={() => (searchQuery.value ? clearSearchQuery() : refresh())} />
              ) : null}

              {rows.length > 0 && !showInitialLoading && (
                <>
                  {view === "aa" && activeDim.value === "intelligence" && (
                    <p class="ai-leaderboard-sort-hint" role="note">
                      默认按 <strong>Intelligence Index（AA 综合智力指数）</strong> 排序 —— 由 AA 加权 9
                      项评测得出，Pulse 直接引用、未本地重算加权。点击其它列头可切换为单维度排序。
                    </p>
                  )}
                  <LeaderboardTable rows={rows} view={view} />
                </>
              )}
            </div>
          </section>

          <details class="ai-lb-secondary-insights">
            <summary>查看补充视图</summary>
            {view === "aa" && <ValueScatter items={rows} />}
            {view === "arena" && <ArenaBubbleChart items={rows} board={activeBoard.value} />}
            <TopPodium rows={rows} view={view} />
          </details>
        </main>

        <aside class="ai-lb-context-rail" aria-label="模型详情提示">
          <div class="ai-lb-context-rail__title">详情</div>
          <div class="ai-lb-context-rail__state">未选择行</div>
          <p>点击表格中的模型名称，查看模型切片、来源和原始数据。</p>
        </aside>
      </div>

      <ModelDetailDrawer />
      <ComparePanel onAnalyze={() => setAnalysisOpen(true)} />
      <AIAnalysisPanel open={analysisOpen} onClose={() => setAnalysisOpen(false)} />

      <AttributionFooter attribution={attribution.value} />
    </div>
  );
}

export default AiLeaderboardPage;
