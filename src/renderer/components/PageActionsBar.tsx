/**
 * src/renderer/components/PageActionsBar.tsx
 *
 * 把原 TopBar 的全局动作 (搜索 / AI 任务 / 通知 / overflow 菜单) 合并到
 * PageHeader 右侧, 跟 LibraryPage 的「检查更新」按钮同行.
 *
 * 原 TopBar 已删除 (2026-06-27 整合进 PageHeader).
 */
import { useEffect, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import { api } from "../api.ts";
import { showToast } from "../store/toast-store.ts";
import { toggleDigestDrawer } from "../store/ai-store.ts";
import { toggleWatchlistModal } from "../watchlist/watchlist-store.ts";
import { toggleRemindersOpen } from "../reminders/remindersStore.ts";
import { toggleRecentOpen } from "../recent/recentStore.ts";
import { openReleaseNotes } from "../store/release-notes-store.ts";
import { navigateTo } from "../store/route-store.ts";
import {
  IconBot, IconMoreHorizontal,
  IconStar, IconSettings, IconCalendar, IconNote,
} from "./icons.tsx";

/** 从 catch 的值里安全提取 message 字符串（无则空串）。 */
function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  return "";
}

export function PageActionsBar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);

  // 用 fixed + portal 渲染 overflow menu, 跳出 .page-header 和 .app-shell-view
  // 的 stacking context, 避免菜单被父容器裁切或被左侧导航遮挡.
  useEffect(() => {
    if (!menuOpen || !overflowRef.current) return undefined;
    const el = overflowRef.current;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setMenuPos({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onDocClick(e: MouseEvent) {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  async function exportResults(format: "json" | "csv") {
    if (!api.detectResultsExport) {
      showToast("导出 IPC 暂不可用, 请升级到 v2.51+", "info", 2500);
      setMenuOpen(false);
      return;
    }
    try {
      const r = await api.detectResultsExport({ format });
      if (r && r.ok) {
        showToast(`已导出 ${format.toUpperCase()} → ${r.path}`, "success", 3500);
      } else {
        showToast(`导出失败: ${(r && (r.reason || r.error)) || "未知错误"}`, "error", 3000);
      }
    } catch (err) {
      showToast(`导出异常: ${errMsg(err) || "未知错误"}`, "error", 3000);
    } finally {
      setMenuOpen(false);
    }
  }

  // drawer 打开后顺手关掉 overflow 菜单 (顶层只有 overflow 在监听 doc click).
  function openDrawer(action: () => void) {
    setMenuOpen(false);
    action();
  }

  // Phase 32: 错误诊断改为路由跳转 (旧 DiagnosticsDrawer 已删除, 复用 DiagnosticsPage)
  function openDiagnosticsPage() {
    setMenuOpen(false);
    navigateTo("diagnostics");
    return undefined;
  }

  async function checkSelfUpdateNow() {
    if (typeof api.selfUpdateCheck !== "function") {
      showToast("Pulse 自更新暂不可用, 请检查 IPC", "info", 2500);
      setMenuOpen(false);
      return;
    }
    try {
      const result = await api.selfUpdateCheck();
      if (result && result.ok === false) {
        showToast(`检查 Pulse 新版本失败: ${result.error || result.reason || "未知错误"}`, "error", 3000);
      } else {
        showToast("已发起 Pulse 新版本检查", "info", 1800);
      }
    } catch (err) {
      showToast(`检查 Pulse 新版本异常: ${errMsg(err) || "未知错误"}`, "error", 3000);
    } finally {
      setMenuOpen(false);
    }
  }

  // Release Notes: 拉当前版本 payload 后打开 wizard (manual 入口, 不写 mark-seen)
  async function openReleaseNotesNow() {
    const getCurrent = api.releaseNotes && api.releaseNotes.getCurrent;
    if (typeof getCurrent !== "function") {
      showToast("Release Notes 暂不可用, 请检查 IPC 注册", "info", 2500);
      setMenuOpen(false);
      return;
    }
    try {
      const payload = await getCurrent();
      if (!payload) {
        showToast("当前版本暂无 Release Notes", "info", 2500);
        setMenuOpen(false);
        return;
      }
      setMenuOpen(false);
      openReleaseNotes("manual", payload);
    } catch (err) {
      showToast(`Release Notes 加载失败: ${errMsg(err)}`, "error", 2500);
      setMenuOpen(false);
    }
  }

  return (
    <>
      <button
        type="button"
        class="page-action-icon-btn page-action-ai"
        aria-label="AI 任务"
        title="AI 任务"
        data-testid="page-action-ai-tasks"
        onClick={() => toggleDigestDrawer()}
      >
        <IconBot size={16} />
      </button>
      <div class="page-action-overflow" ref={overflowRef}>
        <button
          type="button"
          class="page-action-icon-btn"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="更多"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          data-testid="page-action-overflow-toggle"
        >
          <IconMoreHorizontal size={16} />
        </button>
      </div>
      {menuOpen && menuPos && typeof document !== "undefined" && createPortal(
        // React 合成事件的 stopPropagation 只挡 React 事件树, 不挡 document 上的原生监听.
        // doc 上的 mousedown listener 会先关菜单 → portal 卸载 → click onClick 永不触发.
        // 必须用 nativeEvent.stopImmediatePropagation() 真正拦截原生事件冒泡到 document.
        <ul
          class="page-action-menu page-action-menu-portal"
          role="menu"
          style={{ top: `${menuPos.top}px`, right: `${menuPos.right}px` }}
          onMouseDown={(e: MouseEvent) => {
            e.stopPropagation();
            const native = e as unknown as { nativeEvent?: { stopImmediatePropagation?: () => void } };
            if (native.nativeEvent && typeof native.nativeEvent.stopImmediatePropagation === "function") {
              native.nativeEvent.stopImmediatePropagation();
            }
          }}
          onClick={(e: MouseEvent) => {
            e.stopPropagation();
            const native = e as unknown as { nativeEvent?: { stopImmediatePropagation?: () => void } };
            if (native.nativeEvent && typeof native.nativeEvent.stopImmediatePropagation === "function") {
              native.nativeEvent.stopImmediatePropagation();
            }
          }}
        >
          <li><button role="menuitem" data-testid="page-action-menu-watchlist" onClick={() => openDrawer(toggleWatchlistModal)}><IconStar size={14} />关注列表</button></li>
          <li><button role="menuitem" data-testid="page-action-menu-diagnostics" onClick={openDiagnosticsPage}><IconSettings size={14} />错误诊断</button></li>
          <li><button role="menuitem" data-testid="page-action-menu-self-update" onClick={() => checkSelfUpdateNow()}>检查 Pulse 新版本</button></li>
          <li><button role="menuitem" data-testid="page-action-menu-reminders" onClick={() => openDrawer(toggleRemindersOpen)}><IconCalendar size={14} />Reminders</button></li>
          <li><button role="menuitem" data-testid="page-action-menu-recent" onClick={() => openDrawer(toggleRecentOpen)}><IconCalendar size={14} />Recent Activity</button></li>
          <li class="page-action-menu-divider" />
          <li><button role="menuitem" data-testid="page-action-menu-export-json" onClick={() => exportResults("json")}>导出 JSON</button></li>
          <li><button role="menuitem" data-testid="page-action-menu-export-csv" onClick={() => exportResults("csv")}>导出 CSV</button></li>
          <li class="page-action-menu-divider" />
          <li><button role="menuitem" data-testid="page-action-menu-release-notes" onClick={() => openReleaseNotesNow()}><IconNote size={14} />Release Notes</button></li>
        </ul>,
        document.body,
      )}
    </>
  );
}

export default PageActionsBar;
