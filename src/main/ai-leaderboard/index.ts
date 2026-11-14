/**
 * src/main/ai-leaderboard/index.ts
 *
 * 模块出口（供 IPC 层 / scheduler 调用）。
 *   - getLeaderboard: 聚合入口（对外稳定契约）
 *   - registerLeaderboardScheduler: 注册每日同步调度器
 *   - triggerLeaderboardSync: 手动/事件触发一次同步（含未注册兜底）
 */
"use strict";

import { getLeaderboard, matchesCategory, onRawRefreshed, SOURCE_KEYS } from "./aggregator";
import { registerLeaderboardScheduler } from "./scheduler";

let _scheduler: any = null;

/**
 * 注册并对齐模块级调度器句柄（scheduler.start 由 bootstrap 调用）。
 * @param deps
 * @returns {{start:function, stop:function, triggerNow:function}}
 */
export function registerLeaderboardSchedulerWrapped(deps: any): any {
  _scheduler = registerLeaderboardScheduler(deps || {});
  return _scheduler;
}

/**
 * 触发一次同步（预热缓存）。未注册调度器时直接打聚合（graceful）。
 * @returns {Promise<void>}
 */
// 2026-07-26: triggerLeaderboardSync 移除 export (零 caller — schedulers.ts 走
//   registerLeaderboardScheduler alias, IPC 层无手动触发入口). 本地 helper 保留
//   备未来 IPC 接入; 暂作内部函数.
async function _triggerLeaderboardSync(): Promise<void> {
  if (_scheduler && typeof _scheduler.triggerNow === "function") {
    await _scheduler.triggerNow();
    return;
  }
  // 调度器尚未注册：直接触发一次聚合（force=false 仅预热磁盘缓存）
  await getLeaderboard({ force: false });
}

export { getLeaderboard, matchesCategory, onRawRefreshed, SOURCE_KEYS };
export { registerLeaderboardSchedulerWrapped as registerLeaderboardScheduler };

