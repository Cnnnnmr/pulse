/**
 * src/renderer/search/search-nav.js
 *
 * A3: 搜索结果跳转. 切面板 + 滚动 + 高亮 (复用 .search-highlight class).
 * 找不到目标元素时只切面板, console.warn.
 */
import { setActiveNav } from '../nav/navStore.ts';
import { closeSearch } from './searchStore.ts';

const HIGHLIGHT_CLASS = 'search-highlight';
const HIGHLIGHT_DURATION_MS = 3000;

let highlightTimer: ReturnType<typeof setTimeout> | null = null;

function scrollAndHighlight(selector: string) {
  const el = document.querySelector(selector);
  if (!el) {
    console.warn(`[search-nav] target not found: ${selector}`);
    return;
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add(HIGHLIGHT_CLASS);
  if (highlightTimer) clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    el.classList.remove(HIGHLIGHT_CLASS);
    highlightTimer = null;
  }, HIGHLIGHT_DURATION_MS);
}

function cssEscape(s: string) {
  if (typeof window !== 'undefined' && window.CSS && typeof window.CSS.escape === 'function') {
    return window.CSS.escape(s);
  }
  return String(s).replace(/["\\]/g, '\\$&');
}

export function navigateToResult(result: any) {
  if (!result) return;
  const { source, nativeId } = result;
  switch (source) {
    case 'news':
      setActiveNav('news'); // P-N+ 合并: 单 nav "news" 包裹 IT + 微博热搜
      scrollAndHighlight(`[data-article-id="${cssEscape(nativeId)}"]`);
      break;
    case 'ai-task':
      setActiveNav('ai-tasks');
      scrollAndHighlight(`[data-task-key="${cssEscape(nativeId)}"]`);
      break;
    case 'reminder':
      setActiveNav('reminders');
      scrollAndHighlight(`[data-reminder-id="${cssEscape(nativeId)}"]`);
      break;
    case 'app':
      setActiveNav('versions');
      scrollAndHighlight(`[data-name="${cssEscape(nativeId)}"]`); // AppRow 已有 data-name
      break;
    default:
      console.warn(`[search-nav] unknown source: ${source}`);
  }
  closeSearch();
}
