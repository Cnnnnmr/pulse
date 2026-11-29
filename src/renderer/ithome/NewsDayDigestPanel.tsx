/**
 * src/renderer/ithome/NewsDayDigestPanel.tsx
 *
 * v3.7: 「一天新闻汇总分析」面板 — 展示当天新闻的 AI 日报
 * (今日总览 / 重点事件 / 趋势观察 / 值得跟踪)。
 * 缓存于 ithome_news.dayDigests[dateKey], 内容变化自动失效重算。
 */
import { useEffect, useState } from "preact/hooks";
import {
  ithomeDayDigests,
  ithomeDayDigestBusy,
  ithomeDayDigestError,
  fetchIthomeDayDigest,
} from "./store.ts";
import { IconChevronUp, IconChevronDown, IconSparkles } from "../components/icons.tsx";

function formatDigestTime(ts?: number) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function NewsDayDigestPanel({
  dateKey,
  onCollapse,
}: {
  dateKey: string;
  onCollapse?: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const [started, setStarted] = useState(false);
  const digests = ithomeDayDigests.value;
  const busyForDate = ithomeDayDigestBusy.value === dateKey;
  const error = ithomeDayDigestError.value[dateKey] || "";
  const digest = digests[dateKey];

  // 首次展开时若无缓存且无错误 → 不自动生成, 等用户点「生成日报」(避免意外 token 消耗)
  useEffect(() => {
    setExpanded(true);
  }, [dateKey]);

  async function handleGenerate(force: boolean) {
    const ok = await fetchIthomeDayDigest(dateKey, force);
    if (ok && ok.ok) setStarted(true);
  }

  const paragraphs = String(digest?.text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return (
    <section class="ithome-digest-panel" aria-label="今日新闻汇总">
      <div class="ithome-digest-head">
        <button
          type="button"
          class="ithome-digest-toggle"
          aria-expanded={expanded}
          aria-controls="ithome-digest-content"
          onClick={() => setExpanded((v) => !v)}
        >
          <span class="ithome-digest-toggle-main">
            <IconSparkles size={16} />
            <strong>今日汇总</strong>
            <span class="ithome-digest-subtitle">
              {digest
                ? `${digest.articleCount || 0} 篇${digest.cached ? " · 缓存" : " · 已生成"}`
                : "聚合当天全部新闻"}
            </span>
          </span>
          {expanded ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
        </button>
        <div class="ithome-digest-actions">
          <button
            type="button"
            class="ithome-digest-generate"
            onClick={() => void handleGenerate(Boolean(digest))}
            disabled={busyForDate}
          >
            <IconSparkles size={14} />
            {busyForDate
              ? "生成中…"
              : digest
                ? "重新生成"
                : started
                  ? "再试一次"
                  : "生成日报"}
          </button>
          {onCollapse && (
            <button
              type="button"
              class="ithome-digest-close"
              aria-label="收起今日汇总"
              onClick={() => onCollapse()}
            >
              ✕
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div id="ithome-digest-content" class="ithome-digest-content">
          {error && <p class="ithome-digest-error" role="alert">{error}</p>}
          {digest && !error && (
            <div class="ithome-digest-meta">
              生成于 {formatDigestTime(digest.generatedAt)} · 覆盖 {digest.articleCount || 0} 篇新闻
            </div>
          )}
          {paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {!digest && !busyForDate && !error && (
            <p class="ithome-digest-placeholder">
              点击「生成日报」，AI 会把当天全部新闻聚合为一份日报（总览 / 重点事件 / 趋势观察 / 值得跟踪）。
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export default NewsDayDigestPanel;
