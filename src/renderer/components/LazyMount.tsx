/**
 * LazyMount — 浮层首次打开时才 dynamic import, 加载成功后保持挂载.
 *
 * 跟 LazyNavPanel 同款 useState + useEffect 方案 (项目没有 ErrorBoundary,
 * 不用 preact/compat lazy + Suspense).
 *
 * 语义:
 *   - signal 为 false 且未加载: 不 import, 渲染 null
 *   - 首次 open: 渲染轻量 fallback (aria-busy), 同时开始 import
 *   - 加载成功: 渲染组件, 之后常驻 (关闭由组件自己 return null, 保留本地 state)
 *   - 加载失败: fallback 消失 (返回 null), 下次重开自动重试
 */
import type { ComponentType } from "preact";
import type { Signal } from "@preact/signals";
import { useEffect, useState } from "preact/hooks";

export type LazyMountProps = {
  signal: Signal<boolean>;
  load: () => Promise<ComponentType>;
};

function DefaultFallback() {
  return (
    <div
      class="drawer-loading global-lazy-fallback"
      role="status"
      aria-busy="true"
      aria-label="加载中"
      style={{
        position: "fixed",
        inset: "0",
        zIndex: 2147483000,
        pointerEvents: "none",
        background: "transparent",
      }}
    >
      <p>加载中…</p>
    </div>
  );
}

export function LazyMount({
  signal,
  load,
}: LazyMountProps) {
  const [Comp, setComp] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const open = signal.value;

  useEffect(() => {
    if (!open) {
      if (failed) setFailed(false);
      return undefined;
    }
    if (Comp || failed) return undefined;
    let alive = true;
    load()
      .then((Loaded) => {
        if (!alive) return;
        setComp(() => Loaded);
      })
      .catch((err) => {
        if (!alive) return;
        console.warn("[LazyMount] load failed", err);
        setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [open, Comp, failed, load]);

  if (!Comp) {
    return open && !failed ? <DefaultFallback /> : null;
  }
  return <Comp />;
}
