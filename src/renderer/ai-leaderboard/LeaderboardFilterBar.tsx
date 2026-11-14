/**
 * src/renderer/ai-leaderboard/LeaderboardFilterBar.tsx
 *
 * 对齐 ai-leaderboard-redesign-preview：分段视角切换 + 工具栏（左筛选 / 右搜索刷新）
 */
import { useState, useEffect } from "preact/hooks";
import {
  activeView,
  activeDim,
  activeLB,
  activeVendor,
  licenseFilter,
  searchQuery,
  loading,
  setVendor,
  setLicenseFilter,
  setSearchQuery,
  clearSearchQuery,
  refresh,
} from "./aiLeaderboardStore.ts";
import {
  VIEWS,
  SORT_COLUMN_LABELS,
  VENDOR_OPTIONS,
  LICENSE_FILTER_OPTIONS,
} from "./types.ts";
import { IconSearch } from "../components/icons.tsx";

export function LeaderboardFilterBar() {
  const [q, setQ] = useState(searchQuery.value);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // 外部（如性价比榜点击跳转）改了搜索时，回灌本地输入态，保持搜索框与过滤一致
  useEffect(() => {
    setQ(searchQuery.value);
    // ponytail: searchQuery 是 signal — 回灌逻辑由外部 setSearchQuery 触发本组件重渲染后走到 effect
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery.value]);

  function onSearch(e: Event) {
    const v = (e.currentTarget as HTMLInputElement).value;
    setQ(v);
    setSearchQuery(v);
  }
  function onClear() {
    setQ("");
    clearSearchQuery();
  }
  function onSearchKey(e: KeyboardEvent) {
    if (e.key === "Escape" && q) {
      e.preventDefault();
      onClear();
    }
  }

  const view = activeView.value;
  const metricText = sortKeyLabel(view);
  const hasActiveFilter = activeVendor.value !== "all" || licenseFilter.value !== "all" || !!q;
  const viewMeta = VIEWS[view as keyof typeof VIEWS] || VIEWS.aa;

  return (
    <div class={`ai-leaderboard-filter-bar${filtersOpen ? " is-filters-open" : ""}`}>
      <div class="ai-leaderboard-toolbar-row">
        <div class="ai-leaderboard-toolbar__left">
          <div class="ai-lb-toolbar-context">
            <span class={`ai-lb-toolbar-context__dot ai-lb-toolbar-context__dot--${view}`} aria-hidden="true" />
            <strong>{viewMeta.label}</strong>
            <span class="ai-lb-toolbar-context__separator">·</span>
            <span>{metricText}</span>
            {(view === "aa" || view === "livebench") && <span class="ai-lb-toolbar-context__scope">仅 LLM</span>}
          </div>
        </div>

        <div class="ai-leaderboard-toolbar__right">
          <button
            type="button"
            class={`ai-leaderboard-filter-toggle${hasActiveFilter ? " has-active" : ""}`}
            aria-expanded={filtersOpen}
            aria-controls="ai-leaderboard-advanced-filters"
            onClick={() => setFiltersOpen((value) => !value)}
          >
            筛选{hasActiveFilter ? " · 已启用" : ""}
          </button>

          <div class="ai-leaderboard-search" role="search">
            <span class="ai-leaderboard-search__icon" aria-hidden="true"><IconSearch size={15} /></span>
            <input
              id="ai-leaderboard-search-input"
              type="search"
              class="ai-leaderboard-search__input"
              role="searchbox"
              aria-label="搜索模型"
              aria-controls="ai-leaderboard-table"
              placeholder="搜索模型 / 厂商…"
              value={q}
              onInput={onSearch}
              onKeyDown={onSearchKey}
            />
            {q && (
              <button
                type="button"
                class="ai-leaderboard-search__clear"
                aria-label="清除搜索"
                onClick={onClear}
              >
                ×
              </button>
            )}
          </div>

          <div id="ai-leaderboard-advanced-filters" class="ai-leaderboard-advanced-control ai-leaderboard-advanced-control--right">
            <label class="ai-leaderboard-select ai-leaderboard-select--toolbar">
              <span class="ai-leaderboard-select__label">厂商</span>
              <select
                class="ai-leaderboard-select__input"
                value={activeVendor.value}
                onChange={(e) => setVendor(e.currentTarget.value)}
              >
                {VENDOR_OPTIONS.map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </label>
            <div class="ai-leaderboard-chips" role="group" aria-label="许可筛选">
              {LICENSE_FILTER_OPTIONS.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  class={`ai-leaderboard-chip${licenseFilter.value === o.key ? " is-active" : ""}`}
                  aria-pressed={licenseFilter.value === o.key}
                  onClick={() => setLicenseFilter(o.key)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            class="ai-leaderboard-refresh ai-leaderboard-refresh--primary"
            onClick={() => refresh()}
            disabled={loading.value}
          >
            {loading.value ? "刷新中…" : "刷新"}
          </button>
        </div>
      </div>
    </div>
  );
}

function sortKeyLabel(view: string) {
  if (view === "arena") return "综合 ELO";
  if (view === "livebench") return SORT_COLUMN_LABELS[activeLB.value as keyof typeof SORT_COLUMN_LABELS] || "LiveBench Overall";
  if (view === "huggingface") return SORT_COLUMN_LABELS[activeDim.value as keyof typeof SORT_COLUMN_LABELS] || "Downloads";
  return SORT_COLUMN_LABELS[activeDim.value as keyof typeof SORT_COLUMN_LABELS] || "Intelligence Index";
}

export default LeaderboardFilterBar;
