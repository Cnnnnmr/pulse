/**
 * src/renderer/components/NavDrawerItem.tsx
 *
 * Phase 9: 改名自 SideNavItem — 现在唯一使用者是 NavDrawer (老的 SideNav.tsx 已删).
 * 单个 nav item 的拖拽 + 右键菜单子组件.
 *
 * Props:
 *   - item: { key, label, tooltip? }
 *   - active: boolean
 *   - collapsed: boolean
 *   - onSelect(key): 切 activeNav
 *   - onReorder(fromKey, toKey, position): 调 sidenav-prefs.reorderItems
 *     (sidenav-prefs 文件名保留: localStorage key = "pulse.sidenav.prefs.v1", 不能动 — 兼容老用户)
 *   - onHide(key): 调 sidenav-prefs.hideItem
 *   - onMoveTop(key): onMoveBottom(key): 调 onReorder to 0 / to last
 *
 * 设计 (spec §3.2):
 *   - ondragstart: setData + classList.add('nav-drawer-item-dragging')
 *   - ondragover: preventDefault + 根据 mouse Y vs target mid 算 before/after, 加 class
 *   - ondragend: 清 dragging class
 *   - ondrop: 调 onReorder, 清 drop-before/-after class
 *   - oncontextmenu: preventDefault, 打开 <dialog>
 */

import { useEffect, useRef, useState } from "preact/hooks";
import { Badge } from "./Badge.tsx";
import {
  NavIcon,
  IconChevronDown,
  IconChevronUp,
  IconTrash,
} from "./icons.tsx";

type NavDrawerItemLike = {
  key: string;
  label: string;
  tooltip?: string;
};

export function NavDrawerItem({
  item,
  active = false,
  collapsed = false,
  badge = 0,
  onSelect,
  onReorder,
  onHide,
  onMoveTop,
  onMoveBottom,
  draggable = true,
}: {
  item: NavDrawerItemLike;
  active?: boolean;
  collapsed?: boolean;
  badge?: number;
  onSelect?: (_key: string) => void;
  onReorder?: (_fromKey: string, _toKey: string, _position: "before" | "after") => void;
  onHide?: (_key: string) => void;
  onMoveTop?: (_key: string) => void;
  onMoveBottom?: (_key: string) => void;
  draggable?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const liRef = useRef<HTMLLIElement | null>(null);
  const [dropPosition, setDropPosition] = useState<"before" | "after" | null>(null);

  // contextmenu 弹窗: 始终在 li 上右键就开, 不论 active / collapsed
  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    if (dialogRef.current && typeof dialogRef.current.showModal === "function") {
      dialogRef.current.showModal();
    } else {
      // fallback: 无 dialog API 时弹 alert 风格的简易菜单 (Electron 通常支持 showModal)
      console.warn(`NavDrawerItem(${item.key}): <dialog> showModal not available`);
    }
  }

  function closeMenu() {
    if (dialogRef.current && typeof dialogRef.current.close === "function") {
      dialogRef.current.close();
    }
  }

  function handleDragStart(e: DragEvent) {
    if (!draggable) {
      e.preventDefault();
      return;
    }
    e.dataTransfer!.setData("text/plain", item.key);
    e.dataTransfer!.effectAllowed = "move";
    if (liRef.current) liRef.current.classList.add("nav-drawer-item-dragging");
  }

  function handleDragOver(e: DragEvent) {
    if (!draggable) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
    if (!liRef.current) return;
    const rect = liRef.current.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const pos = e.clientY < midY ? "before" : "after";
    if (dropPosition !== pos) setDropPosition(pos);
    liRef.current.classList.toggle("nav-drawer-item-drop-before", pos === "before");
    liRef.current.classList.toggle("nav-drawer-item-drop-after", pos === "after");
  }

  function clearDropIndicator() {
    setDropPosition(null);
    if (liRef.current) {
      liRef.current.classList.remove("nav-drawer-item-drop-before");
      liRef.current.classList.remove("nav-drawer-item-drop-after");
      liRef.current.classList.remove("nav-drawer-item-dragging");
    }
  }

  function handleDragEnd() {
    clearDropIndicator();
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    const fromKey = e.dataTransfer!.getData("text/plain");
    if (!fromKey || fromKey === item.key) {
      clearDropIndicator();
      return;
    }
    const rect = liRef.current ? liRef.current.getBoundingClientRect() : null;
    let pos = dropPosition;
    if (!pos && rect) {
      const midY = rect.top + rect.height / 2;
      pos = e.clientY < midY ? "before" : "after";
    }
    if (onReorder) onReorder(fromKey, item.key, pos || "before");
    clearDropIndicator();
  }

  function handleHide() {
    if (onHide) onHide(item.key);
    closeMenu();
  }
  function handleMoveTop() {
    if (onMoveTop) onMoveTop(item.key);
    closeMenu();
  }
  function handleMoveBottom() {
    if (onMoveBottom) onMoveBottom(item.key);
    closeMenu();
  }

  // dialog 外部点击关闭 (Electron 默认不支持 backdrop click, 我们手动绑)
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return undefined;
    function onCancel(e: Event) {
      e.preventDefault();
      dlg!.close();
    }
    dlg.addEventListener("cancel", onCancel);
    return () => dlg.removeEventListener("cancel", onCancel);
  }, []);

  return (
    <li
      ref={liRef}
      key={item.key}
      class={`nav-drawer-item${active ? " nav-drawer-item-active" : ""}`}
      data-nav={item.key}
      draggable={draggable}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDrop={handleDrop}
      onContextMenu={draggable ? handleContextMenu : undefined}
    >
      <button
        class="nav-drawer-button"
        onClick={() => onSelect && onSelect(item.key)}
        title={collapsed ? item.tooltip : ""}
        aria-label={item.label}
      >
        <span class="nav-drawer-icon" aria-hidden="true"><NavIcon navKey={item.key} size={18} /></span>
        {badge > 0 && (
          <Badge
            type="navdrawer"
            ariaLabel={`${badge} 条未读`}
            title={item.tooltip || item.label}
            max={99}
          >
            {badge}
          </Badge>
        )}
        {!collapsed && <span class="nav-drawer-label">{item.label}</span>}
      </button>
      {draggable && (
        <dialog
          ref={dialogRef}
          class="nav-drawer-context-menu"
          aria-label={`${item.label} 操作`}
        >
          <div class="nav-drawer-context-menu__title">
            <NavIcon navKey={item.key} size={16} /> {item.label}
          </div>
          <button type="button" class="nav-drawer-context-menu__btn" onClick={handleMoveTop}>
            <IconChevronUp size={14} /> 移到顶部
          </button>
          <button type="button" class="nav-drawer-context-menu__btn" onClick={handleMoveBottom}>
            <IconChevronDown size={14} /> 移到底部
          </button>
          <button type="button" class="nav-drawer-context-menu__btn nav-drawer-context-menu__btn--danger" onClick={handleHide}>
            <IconTrash size={14} /> 隐藏
          </button>
          <button type="button" class="nav-drawer-context-menu__btn nav-drawer-context-menu__btn--cancel" onClick={closeMenu}>
            取消
          </button>
        </dialog>
      )}
    </li>
  );
}

export default NavDrawerItem;
