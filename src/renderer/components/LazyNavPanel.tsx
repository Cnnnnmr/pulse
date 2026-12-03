/**
 * src/renderer/components/LazyNavPanel.tsx
 *
 * Q4 v4: 非默认 nav 面板 dynamic import, 配合 esbuild splitting 降低首屏解析量.
 */
import { useState, useEffect } from 'preact/hooks';
import type { ComponentType } from 'preact';
import { VersionsLayout } from './VersionsLayout.tsx';

const LOADERS = {
  assistant: () =>
    import('../assistant/GlobalChatDrawer.tsx').then((m) => () => (
      <div class="assistant-page">
        <m.GlobalChatDrawer inline />
      </div>
    )),
  // P-N+: 'news' 单 nav 合并 IT 新闻 + 微博热搜, 容器做 sub-tab 切换.
  // 子 layout (ithome / wechat-hot) 仍走独立 chunk, 这里不再单独暴露.
  // (v3.4: invest/goofish/vault loader 已随三模块移除)
  news: () => import('../news/NewsLayout.tsx').then((m) => m.NewsLayout),
  github: () =>
    import('../github/GithubLayout.tsx').then((m) => m.GithubLayout),
  'codex-accounts': () =>
    import('./CodexAccountsPage.tsx').then((m) => m.CodexAccountsPage),
};

export function LazyNavPanel({
  nav,
}: {
  nav: string;
}) {
  const [Panel, setPanel] = useState<ComponentType | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (nav === 'versions') {
      setPanel(() => VersionsLayout);
      setLoading(false);
      return undefined;
    }
    const loader = LOADERS[nav as keyof typeof LOADERS];
    if (!loader) {
      setPanel(() => VersionsLayout);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setPanel(null);
    loader()
      .then((Comp) => {
        if (!cancelled) {
          setPanel(() => Comp);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPanel(() => VersionsLayout);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [nav]);

  if (loading || !Panel) {
    return <div class="nav-panel-loading">加载中…</div>;
  }
  return <Panel />;
}
