/**
 * src/main/bootstrap/ai-tasks.ts
 *
 * 初始化 TaskSummaryEngine wiring — 不跑 LLM 不扫盘, 仅装配.
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).
import type {} from "electron";

import { mainLog } from "../log";
import { buildTaskSummaryEngine } from "../../ai-sessions/wiring";

/**
 * @param {object} deps
 * @param {object} deps.stateStore
 */
export function initAiTasksWiring(deps: any) {
  try {
    const { stateStore } = deps;
    const stateOverride = stateStore.loadAISessionsConfig();
    const cfgBase =
      stateOverride && typeof stateOverride === "object"
        ? stateOverride
        : { enabled: false, provider: "deepseek", cloud: null };

    const wiring = buildTaskSummaryEngine({
      config: cfgBase,
      runtimeOverride: stateStore.loadAISessionsConfig(),
      log: {
        info: (...a: any[]) => (mainLog as any).info(...a),
        warn: (...a: any[]) => (mainLog as any).warn(...a),
        error: (...a: any[]) => (mainLog as any).error(...a),
      },
    });
    (globalThis as any).__pulse_aiTasks = wiring;
    (globalThis as any).__pulse_aiSessionsBaseCfg = cfgBase;
    const detectorNames = wiring.detectors.map((d: any) => d.appName).join(",");
    mainLog.info(
      `[tasks] wiring ready: provider=${wiring.providerId} detectors=[${detectorNames}]`,
    );
  } catch (err: any) {
    // 启动关键路径: wiring 失败只降级, 决不能断掉 whenReady 链
    // (2026-09-15: 曾因 try 外的 loadAISessionsConfig 抛错导致整个启动静默中断)
    mainLog.warn(
      `[tasks] initAiTasksWiring failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

