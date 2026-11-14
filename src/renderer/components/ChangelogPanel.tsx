/**
 * src/renderer/components/ChangelogPanel.tsx
 *
 * Phase 14: inline changelog 展示. 安全渲染 (marked + DOMPurify).
 * Phase 18: 顶部加 "older releases" 列表, 用户可切换看历史版本 release notes.
 * 父组件 (AppRow) 管理展开状态, 本组件只负责渲染.
 */

import { useState, useMemo, useEffect, useRef } from 'preact/hooks';
import { renderChangelog } from '../changelog.ts';
import { ChangelogSummary } from './ChangelogSummary.tsx';
import { api } from '../api.ts';
import type { ResultLike } from './appTypes.ts';

type HistoryItem = { version: string; ts?: number; changelog?: string; changelog_url?: string };
type ResultWithChangelog = ResultLike & {
  changelog_format?: "html" | "md" | string;
  changelog_history?: HistoryItem[];
  release_url?: string;
};
type ChangelogView = number | "current";

/**
 * Deep-link 到 GitHub Releases / 该版本 release page. 主进程 open-url IPC
 * 验证 + shell.openExternal 打开系统浏览器 (Electron target=_blank 默认
 * 在 Pulse 内开新 BrowserWindow, 不是用户预期的"系统浏览器打开").
 */
function openExternal(url: string) {
  if (!url) return;
  if (api && typeof api.openUrl === 'function') {
    api.openUrl(url).catch(() => {});
  } else if (typeof window !== 'undefined' && window.open) {
    // 兜底: 没 preload (例如 dev/snapshot) 时, 用 window.open (browser 内开 tab)
    try { window.open(url, '_blank', 'noopener'); } catch { /* noop */ }
  }
}

/**
 * 根据 source 字段给出 release page 按钮文案. 通用 fallback: "查看发布页".
 * ponytail: hilo_changelog_manifest 的 releaseUrl 是 zip 相对路径 (用于 bulk upgrade
 * 下载, 不是给用户看的 release page URL). 这种 source 不显示按钮 — 避免点了
 * 跳到无效地址. 等 detector 后续拿到真正的 release page URL 再加分支.
 */
function releasesLinkLabel(source: string | undefined | null): string {
  if (typeof source === 'string' && source.includes('github')) {
    return '↗ GitHub Releases';
  }
  if (typeof source === 'string' && source.startsWith('sparkle')) {
    return '↗ 项目主页';
  }
  return '↗ 查看发布页';
}

/**
 * 哪些 source 提供可点击的 release page URL. 不是所有 detector 都给得出 release
 * page (hilo_changelog_manifest 只给 zip 相对路径, 不显示按钮避免跳到无效地址).
 */
function hasReleasesLink(source: string | undefined | null): boolean {
  if (typeof source !== 'string') return true; // 未知 source 信任 detector, 显示按钮
  if (source === 'hilo_changelog_manifest') return false;
  return true;
}

export function ChangelogPanel({ result }: { result: ResultWithChangelog }) {
  const src = result && result.changelog;
  const url = result && result.changelog_url;
  const format = (result && result.changelog_format) || 'md';
  const history = (result && Array.isArray(result.changelog_history)) ? result.changelog_history : [];
  // 当前 detector 返的 release page URL (e.g. github_release.html_url),
  // 永远是该版本的 releases page, 显示在 panel 头部让用户一键跳转.
  const releaseUrl = (result && result.release_url) || '';
  const [view, setView] = useState<ChangelogView>("current"); // 'current' | history index

  // 切换 view 时重置到 current
  const prevResultRef = useRef(result && result.latest_version);
  const resultKey = result && result.latest_version;
  useEffect(() => {
    if (prevResultRef.current !== resultKey) {
      prevResultRef.current = resultKey;
      setView('current');
    }
  }, [resultKey]);

  // 当前选中显示的内容 (在 hook 之前计算, 避免 rules-of-hooks 违规)
  const isCurrent = view === 'current';
  const activeSrc = isCurrent ? (src || '') : (history[view] && history[view].changelog) || '';
  const activeUrl = isCurrent ? url : (typeof view === "number" && history[view] && history[view].changelog_url) || '';
  // 渲染好的 HTML 提前 memo (useMemo 必须在所有 early-return 之前调用)
  const html = useMemo(
    () => renderChangelog(activeSrc, format as "md" | "html", activeUrl),
    [activeSrc, format, activeUrl]
  );

  // 源/url/历史都没有 → 整个 panel 都不渲染
  if (!src && !url && history.length === 0 && !releaseUrl) return null;

  const activeLabel = isCurrent
    ? ((result && result.changelog_source_version) ||
        (result && result.latest_version) ||
        'latest')
    : ((typeof view === "number" && history[view] && history[view].version) || 'older');
  // 更新日志归属版本滞后于展示版本 (官方 changelog 页未同步最新版) 时的提醒.
  // e.g. 展示 5.2.6 但 changelog 实际是 5.2.3 的 → 标注避免误读.
  const changelogLagging =
    isCurrent &&
    result &&
    result.changelog_source_version &&
    result.latest_version &&
    result.changelog_source_version !== result.latest_version;

  // 没源没 changelog_url → 空状态 (仅版本标签 + 历史 tab, 不再展示 fallback 链接)
  if (!activeSrc && !activeUrl) {
    return (
      <div class="changelog-panel">
        <div class="changelog-version-label">{activeLabel}</div>
        {history.length > 0 && <HistoryTabs history={history} view={view} onChange={setView} />}
      </div>
    );
  }

  return (
    <div class="changelog-panel">
      <div class="changelog-panel-head">
        <div class="changelog-version-label">{activeLabel}</div>
        {changelogLagging && (
          <span
            class="changelog-lag-badge"
            title={`更新日志页面尚未同步到最新版 ${result.latest_version}，以下为 ${result.changelog_source_version} 的更新日志`}
          >
            更新日志对应 {result.changelog_source_version}
          </span>
        )}
        {isCurrent && result && result.name && (
          <ChangelogSummary appName={result.name} />
        )}
        {/* ↗ Releases 按钮: 跳到该版本的 release page (e.g. GitHub Releases).
            只在 release_url 存在 + source 提供有效页面 URL 时显示, 走主进程
            open-url IPC → shell.openExternal. hilo_changelog_manifest 的
            releaseUrl 是 zip 相对路径 (无效), 通过 hasReleasesLink 过滤. */}
        {isCurrent && releaseUrl && hasReleasesLink(result.source) && (
          <button
            type="button"
            class="changelog-releases-btn"
            title={`在浏览器打开: ${releaseUrl}`}
            onClick={() => openExternal(releaseUrl)}
          >
            {releasesLinkLabel(result.source)}
          </button>
        )}
      </div>
      <div
        class="changelog-body"
        // 渲染来自 detector 的 release notes, 已经过 DOMPurify.sanitize, 安全
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {history.length > 0 && <HistoryTabs history={history} view={view} onChange={setView} />}
    </div>
  );
}

/**
 * Phase 18: 历史版本 tab. 在面板底部, 用户可点击切换到旧版 release notes.
 */
function HistoryTabs({
  history,
  view,
  onChange,
}: {
  history: HistoryItem[];
  view: ChangelogView;
  onChange: (_next: ChangelogView) => void;
}) {
  if (!history || history.length === 0) return null;
  return (
    <div class="changelog-history">
      <span class="changelog-history-label">历史版本:</span>
      <button
        class={`changelog-history-tab${view === 'current' ? ' active' : ''}`}
        onClick={() => onChange('current')}
      >
        latest
      </button>
      {history.map((h, i) => (
        <button
          key={h.version + i}
          class={`changelog-history-tab${view === i ? ' active' : ''}`}
          onClick={() => onChange(i)}
          title={h.ts ? new Date(h.ts).toLocaleString() : ''}
        >
          {h.version}
        </button>
      ))}
    </div>
  );
}
