/**
 * src/main/ipc/register-vault.ts
 *
 * 密钥存储 (v2.83 底层保留) — IPC 注册。明文只在主进程流转：
 *   vault:list          → 掩码条目列表 (无 value)
 *   vault:set           → 新建/更新 (加密落 Keychain-backed blob)
 *   vault:delete        → reveal/copy/export/import 等 UI 向通道已随密钥库面板移除,
 *                         底层 secret-vault.ts 保留为 GitHub token 等的加密基础设施
 *
 * 2026-11 v3.4: 密钥库面板模块移除, 仅保留 GitHub token 设置所需的最小 IPC 面。
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).

import type {} from "electron";
import type { IpcChannelMap } from "../../shared/ipc-contracts";

import {
  listEntries,
  setEntry,
  deleteEntry,
} from "../vault/secret-vault";

export function registerVaultHandlers(ctx: any) {
  const { safeHandle } = ctx;
  if (typeof safeHandle !== "function") return;

  safeHandle("vault:list", async () => loadEntriesMasked());

  safeHandle(
    "vault:set",
    async (
      _event: unknown,
      payload: IpcChannelMap["vault:set"]["args"][0],
    ) => {
      if (!payload || typeof payload !== "object") {
        return { ok: false, reason: "invalid_payload" };
      }
      return setEntry(payload);
    },
  );

  safeHandle(
    "vault:delete",
    async (_event: unknown, id: IpcChannelMap["vault:delete"]["args"][0]) =>
      deleteEntry(id),
  );
}

/** listEntries 的别名包装 — 保留语义化命名, 便于未来扩展过滤。 */
function loadEntriesMasked() {
  return listEntries();
}
