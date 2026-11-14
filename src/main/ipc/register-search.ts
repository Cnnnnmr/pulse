/**
 * src/main/ipc/register-search.js
 *
 * A3: 搜索 IPC 薄包装. 业务在 searchIndex, 这里只做参数解析 + 错误兜底.
 *
 * Channels:
 *   search:query   { q, source? } → { results, counts }
 *   search:upsert  Doc → void
 *   search:rebuild → void  (诊断用, 从 stateStore 重读重建)
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).

import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { IpcChannelMap } from "../../shared/ipc-contracts";

export function registerSearchIpc(deps: {
  ipcMain: IpcMain;
  searchIndex: any;
  stateStore: any;
  safeHandle?: (
    _channel: string,
    _fn: (..._args: any[]) => any,
  ) => void;
}) {
  const { ipcMain, searchIndex, stateStore } = deps;
  // 有 ctx.safeHandle 就用主进程统一实现；否则本地兜底（必须 ipcMain.handle，不能自引用）
  const safeHandle =
    deps.safeHandle ||
    ((channel: string, fn: (..._args: any[]) => any) => {
      ipcMain.handle(channel, async (...args: any[]) => {
        try {
          return await fn(...args);
        } catch {
          return { ok: false, reason: "threw" };
        }
      });
    });

  safeHandle(
    'search:query',
    async (
      _event: IpcMainInvokeEvent,
      args: IpcChannelMap["search:query"]["args"][0],
    ) => {
    try {
      const a = args || {};
      return searchIndex.query(a.q || '', { source: a.source || null });
    } catch {
      return { results: [], counts: { news: 0, 'ai-task': 0, reminder: 0, app: 0 } };
    }
    },
  );

  safeHandle(
    'search:upsert',
    async (
      _event: IpcMainInvokeEvent,
      doc: IpcChannelMap["search:upsert"]["args"][0],
    ) => {
    try {
      if (doc && doc.id) searchIndex.upsert(doc);
    } catch {
      /* noop */
    }
    },
  );

  safeHandle('search:rebuild', async () => {
    try {
      const state = (stateStore && typeof stateStore.load === 'function') ? stateStore.load() : null;
      searchIndex.buildFromState(state);
    } catch {
      /* noop */
    }
  });
}

