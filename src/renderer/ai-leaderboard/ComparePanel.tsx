/**
 * 模型对比 — FAB + 右侧抽屉（样式对齐 ai-leaderboard-redesign-preview）
 */
import { useEffect, useState } from "preact/hooks";
import {
  compareList,
  clearCompare,
  toggleCompare,
  items,
  activeView,
  crossSourceItems,
  crossSourceLoading,
  crossSourceError,
  loadCrossSource,
  setSearchQuery,
} from "./aiLeaderboardStore.ts";
import { VENDOR_META } from "./types.ts";
import { fmtScore, fmtIndex, fmtSpeed, fmtPricePer1M, fmtCostPerTask, aggregateVendorProfiles, topVendorsByArena, rankVendorsByEloPerDollar } from "./format.ts";
import { compareToMarkdown, copyToClipboard } from "./exportMarkdown.ts";
import { CrossSourceRadar } from "./CrossSourceRadar.tsx";
import { EloPerDollar } from "./EloPerDollar.tsx";
import { IconSparkles, IconX } from "../components/icons.tsx";

const VENDOR_META_ANY = VENDOR_META as Record<string, { label?: string }>;

// 跨源加载/错误态门：雷达与性价比两个标签共用同一套三源拉取状态。
interface CrossSourceGateProps {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  empty: string | null;
  children: import("preact").ComponentChildren;
}
function CrossSourceGate({ loading, error, onRetry, empty, children }: CrossSourceGateProps) {
  if (loading) {
    return <p class="ai-lb-drawer__hint">正在加载跨源数据（Arena + AA + LiveBench）…</p>;
  }
  if (error) {
    return (
      <p class="ai-lb-drawer__hint ai-lb-drawer__hint--err">
        跨源数据加载失败：{error}
        <button
          type="button"
          class="ai-lb-drawer__btn ai-lb-drawer__btn--ghost"
          onClick={onRetry}
        >
          重试
        </button>
      </p>
    );
  }
  if (empty) {
    return <p class="ai-lb-drawer__hint">{empty}</p>;
  }
  return children;
}

interface CompareModel {
  id: string;
  name: string;
  vendor?: string;
  arena?: {
    text?: { score?: number };
    vision?: { score?: number };
    code?: { score?: number };
  };
  aa?: {
    intelligenceIndex?: number;
    codingIndex?: number;
    agenticIndex?: number;
    outputTokensPerSec?: number;
    priceOutputPer1M?: number;
    costPerTask?: number;
  };
}
type CompareRow = {
  label: string;
  get: (_m: CompareModel) => string | undefined;
  raw?: (_m: CompareModel) => number | null | undefined;
  better: "high" | "low" | null;
};

export function ComparePanel({ onAnalyze }: { onAnalyze?: () => void }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState("table");
  const ids = compareList.value;
  const view = activeView.value;

  useEffect(() => {
    if (!open) return undefined;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // 进入雷达/性价比标签且已有选中模型时，触发一次三源联合拉取（store 内幂等）
  useEffect(() => {
    if (open && (tab === "radar" || tab === "value") && ids.length >= 1) {
      loadCrossSource(false);
    }
  }, [open, tab, ids.length]);

  if (ids.length === 0) return null;

  const models: CompareModel[] = ids
    .map((id) => (items.value as CompareModel[]).find((m) => m.id === id))
    .filter((m): m is CompareModel => !!m);

  // 跨源雷达（厂商聚合版）：从三源合并结果按厂商聚合最佳切片。
  // focus = 选中模型所属厂商（高亮）；context = 按 Arena ELO 取 Top-N 作为基准对比。
  const allItems = crossSourceItems.value || [];
  const vendorMap = aggregateVendorProfiles(allItems);
  const focusSet = new Set(models.map((m) => m.vendor));
  const vendorArr = [...vendorMap.entries()].map(([vendor, p]) => ({ vendor, ...p }));
  const focusProfiles = vendorArr
    .filter((p) => focusSet.has(p.vendor))
    .map((p) => ({ ...p, focus: true }));
  const contextProfiles = topVendorsByArena(vendorArr, 10)
    .filter((p) => !focusSet.has(p.vendor))
    .map((p) => ({ ...p, focus: false }));
  const radarProfiles = [...focusProfiles, ...contextProfiles];

  // ELO per $ 排名：选中厂商优先入榜，其余取 Top-N 作基准对比。
  const epdRanked = rankVendorsByEloPerDollar(vendorMap);
  const epdFocus = epdRanked.filter((r) => focusSet.has(r.vendor));
  const epdOthers = epdRanked.filter((r) => !focusSet.has(r.vendor)).slice(0, 15);
  const epdRows = [...epdFocus, ...epdOthers];

  // 点击性价比榜某厂商行 → 关抽屉并把主榜单搜索设为该厂商，跳转到其模型详情
  function handleEpdJump(vendor: string) {
    setSearchQuery(vendor);
    setOpen(false);
  }

  const rows: CompareRow[] = view === "arena"
    ? [
        { label: "厂商", get: (m) => (VENDOR_META_ANY[m.vendor ?? ""] || {}).label || m.vendor, better: null },
        { label: "ELO (text)", get: (m) => fmtScore(m.arena && m.arena.text && m.arena.text.score), raw: (m) => m.arena && m.arena.text && m.arena.text.score, better: "high" },
        { label: "ELO (vision)", get: (m) => fmtScore(m.arena && m.arena.vision && m.arena.vision.score), raw: (m) => m.arena && m.arena.vision && m.arena.vision.score, better: "high" },
        { label: "ELO (code)", get: (m) => fmtScore(m.arena && m.arena.code && m.arena.code.score), raw: (m) => m.arena && m.arena.code && m.arena.code.score, better: "high" },
      ]
    : [
        { label: "厂商", get: (m) => (VENDOR_META_ANY[m.vendor ?? ""] || {}).label || m.vendor, better: null },
        { label: "智能指数", get: (m) => fmtIndex(m.aa && m.aa.intelligenceIndex), raw: (m) => m.aa && m.aa.intelligenceIndex, better: "high" },
        { label: "代码指数", get: (m) => fmtIndex(m.aa && m.aa.codingIndex), raw: (m) => m.aa && m.aa.codingIndex, better: "high" },
        { label: "Agent", get: (m) => fmtIndex(m.aa && m.aa.agenticIndex), raw: (m) => m.aa && m.aa.agenticIndex, better: "high" },
        { label: "速度", get: (m) => fmtSpeed(m.aa && m.aa.outputTokensPerSec), raw: (m) => m.aa && m.aa.outputTokensPerSec, better: "high" },
        { label: "输出价", get: (m) => fmtPricePer1M(m.aa && m.aa.priceOutputPer1M), raw: (m) => m.aa && m.aa.priceOutputPer1M, better: "low" },
        { label: "Cost/Task", get: (m) => fmtCostPerTask(m.aa && m.aa.costPerTask), raw: (m) => (m.aa && typeof m.aa.costPerTask === "number" && m.aa.costPerTask > 0) ? m.aa.costPerTask : null, better: "low" },
      ];

  function bestId(row: CompareRow) {
    if (!row.better || !row.raw || models.length < 2) return null;
    let best = null;
    let bestVal = null;
    for (const m of models) {
      const v = row.raw(m);
      if (v == null || !Number.isFinite(v)) continue;
      if (bestVal == null) {
        bestVal = v;
        best = m.id;
        continue;
      }
      if (row.better === "high" ? v > bestVal : v < bestVal) {
        bestVal = v;
        best = m.id;
      }
    }
    return best;
  }

  return (
    <>
      <section class="ai-lb-compare-tray" aria-label="已选择模型">
        <div class="ai-lb-compare-tray__selection">
          <div class="ai-lb-compare-tray__title">已选择 <strong>{models.length}</strong> 个模型</div>
          <p class="ai-lb-compare-tray__hint">最多支持选择 3 个模型进行对比</p>
          <div class="ai-lb-compare-tray__chips">
            {models.map((model) => (
              <button
                key={model.id}
                type="button"
                class="ai-lb-compare-tray__chip"
                onClick={() => toggleCompare(model.id)}
                aria-label={`移除 ${model.name}`}
              >
                <span>{model.name}</span>
                <IconX size={12} />
              </button>
            ))}
          </div>
        </div>
        <div class="ai-lb-compare-tray__actions">
          <button type="button" class="ai-lb-compare-tray__secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
            查看对比
          </button>
          <button type="button" class="ai-lb-compare-tray__primary" onClick={onAnalyze} disabled={!onAnalyze}>
            <IconSparkles size={15} /> 让 AI 分析 {models.length} 个模型
          </button>
          <button type="button" class="ai-lb-compare-tray__clear" onClick={clearCompare}>清空</button>
        </div>
      </section>

      <div
        class={`ai-lb-drawer-mask${open ? " is-open" : ""}`}
        onClick={() => setOpen(false)}
        aria-hidden={!open}
      />

      <aside
        class={`ai-lb-drawer${open ? " is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="模型对比"
        aria-hidden={!open}
      >
        <header class="ai-lb-drawer__header">
          <span class="ai-lb-drawer__title">
            模型对比（<span>{models.length}</span>）
          </span>
          <div class="ai-lb-drawer__tabs" role="tablist" aria-label="对比视图">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "table"}
              class={`ai-lb-drawer__tab${tab === "table" ? " is-active" : ""}`}
              onClick={() => setTab("table")}
            >
              表格
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "radar"}
              class={`ai-lb-drawer__tab${tab === "radar" ? " is-active" : ""}`}
              onClick={() => setTab("radar")}
            >
              雷达
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "value"}
              class={`ai-lb-drawer__tab${tab === "value" ? " is-active" : ""}`}
              onClick={() => setTab("value")}
            >
              性价比
            </button>
          </div>
          <button
            type="button"
            class="ai-lb-drawer__btn ai-lb-drawer__btn--ghost"
            onClick={async () => {
              const md = compareToMarkdown({ models, rows });
              const ok = await copyToClipboard(md);
              if (ok) {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }
            }}
          >
            {copied ? "已复制 ✓" : "复制"}
          </button>
          <button
            type="button"
            class="ai-lb-drawer__btn ai-lb-drawer__btn--ghost"
            onClick={() => {
              clearCompare();
              setOpen(false);
            }}
          >
            清除
          </button>
          <button
            type="button"
            class="ai-lb-drawer__icon-btn"
            aria-label="关闭"
            onClick={() => setOpen(false)}
          >
            <IconX size={16} />
          </button>
        </header>
        <div class="ai-lb-drawer__body">
          {tab === "value" ? (
            <div class="ai-lb-drawer__epd">
              <CrossSourceGate
                loading={crossSourceLoading.value}
                error={crossSourceError.value}
                onRetry={() => loadCrossSource(true)}
                empty={epdRows.length === 0 ? "所选厂商暂无「ELO + 输出价」数据，可切换其他模型或稍后重试。" : null}
              >
                <EloPerDollar rows={epdRows as never[]} focusSet={focusSet} onJump={handleEpdJump as unknown as null | undefined} />
              </CrossSourceGate>
              <p class="ai-lb-drawer__hint ai-lb-drawer__hint--sub">
                ELO per $ = 厂商最佳 Arena ELO ÷ 最低 AA 输出价；<b>已选</b>厂商高亮，其余为 Top 15 基准对比。
              </p>
            </div>
          ) : tab === "radar" ? (
            <div class="ai-lb-drawer__radar">
              <CrossSourceGate
                loading={crossSourceLoading.value}
                error={crossSourceError.value}
                onRetry={() => loadCrossSource(true)}
                empty={radarProfiles.length === 0 ? "所选厂商暂无跨源数据，可切换其他模型或稍后重试。" : null}
              >
                <CrossSourceRadar profiles={radarProfiles as never[]} />
              </CrossSourceGate>
              <p class="ai-lb-drawer__hint ai-lb-drawer__hint--sub">
                每个厂商取其模型最佳切片；<b>已选</b>厂商高亮，其余为按 Arena ELO 的基准对比（Top 10）。
              </p>
            </div>
          ) : models.length < 2 ? (
            <p class="ai-lb-drawer__hint">再勾选至少 1 个模型即可开始对比。</p>
          ) : (
            <table class="ai-lb-compare__table">
              <thead>
                <tr>
                  <th class="ai-lb-compare__th ai-lb-compare__th--label" scope="col" />
                  {models.map((m) => (
                    <th key={m.id} class="ai-lb-compare__th" scope="col">
                      <span class="ai-lb-compare__name">{m.name}</span>
                      <button
                        type="button"
                        class="ai-lb-compare__remove"
                        aria-label={`移除 ${m.name}`}
                        onClick={() => toggleCompare(m.id)}
                      >
                        <IconX size={12} />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const best = bestId(row);
                  return (
                    <tr key={row.label} class="ai-lb-compare__row">
                      <td class="ai-lb-compare__td ai-lb-compare__td--label">{row.label}</td>
                      {models.map((m) => (
                        <td
                          key={m.id}
                          class={`ai-lb-compare__td${best === m.id ? " is-best" : ""}`}
                        >
                          {row.get(m)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </aside>
    </>
  );
}

export default ComparePanel;
