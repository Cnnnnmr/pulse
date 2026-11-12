/**
 * src/main/ipc/index.ts — IPC handler 注册入口 (按域拆分).
 */

// ponytail: 只用 `import type` (TS 编译期剥除), 运行时全走 CommonJS `require()` +
//          `module.exports = ...`. 见 pool-size.ts 顶部注释原因 (post-build path
//          rewrite 依赖 path 保留裸名).

import type {} from "electron";

import { createIpcContext } from "./context";
import { registerCoreHandlers } from "./register-core";
import { registerAppInfoHandlers } from "./register-app-info";
import { registerTrayConfigHandlers } from "./register-tray-config";
import { registerOpenUrlHandlers } from "./register-open-url";
const {
  registerRemindersRecentHandlers,
} = require("./register-reminders-recent.ts");
import { registerAiHandlers } from "./register-ai";
import { registerGithubHandlers } from "./register-github";
import { registerAiUsageHandlers } from "./register-ai-usage";
import { registerIthomeHandlers } from "./register-ithome";
import { registerIthomeShareHandlers } from "./register-ithome-share";
import { registerWechatHotHandlers } from "./register-wechat-hot";
import { registerMoviesHandlers } from "./register-movies";
import { registerConcertsHandlers } from "./register-concerts";
import { registerAiPromptsHandlers } from "./register-ai-prompts";
import { registerUpgradeAdviceHandlers } from "./register-upgrade-advice";
import { registerUpgradeDiagnosticsHandlers } from "./register-upgrade-diagnostics";
import { registerBriefingHandlers } from "./register-briefing";
import { registerCliPackagesHandlers } from "./register-cli-packages";
const {
  registerChangelogSummaryHandlers,
} = require("./register-changelog-summary.ts");
import { registerAiFeedbackHandlers } from "./register-ai-feedback";
import { registerTokenBudgetHandlers } from "./register-token-budget";
import { registerSelfUpdateHandlers } from "./register-self-update";
const {
  registerConfigPortabilityHandlers,
} = require("./register-config-portability.ts");
const {
  registerVersionsOverviewHandlers,
} = require("./register-versions-overview.ts");
import { registerThemeHandlers } from "./register-theme";
import { registerLeaderboardHandlers } from "./register-leaderboard";
import { registerFinanceHandlers } from "./register-finance";
import { registerVaultHandlers } from "./register-vault";

/**
 * @param {object} deps — 同原 registerIpcHandlers
 */
export function registerIpcHandlers(deps: Record<string, unknown>) {
  const ctx = createIpcContext(deps);
  registerCoreHandlers(ctx);
  registerAppInfoHandlers(ctx);
  registerTrayConfigHandlers(ctx); // Phase v1: tray 菜单配置
  registerOpenUrlHandlers(ctx);
  registerRemindersRecentHandlers(ctx);
  registerAiHandlers(ctx);
  registerGithubHandlers(ctx); // v2.80 GitHub 优秀项目收录
  registerAiUsageHandlers(ctx);
  registerIthomeHandlers(ctx);
  registerIthomeShareHandlers(ctx);
  registerWechatHotHandlers(ctx); // ← 新增
  registerMoviesHandlers(ctx); // 电影模块：热映/即将上映/详情
  registerConcertsHandlers(ctx); // 演出票监控：票牛 + 摩天轮场次票价
  registerAiPromptsHandlers(ctx); // A7: AI prompt 模板化
  registerUpgradeAdviceHandlers(ctx); // A2: 升级建议
  registerUpgradeDiagnosticsHandlers(ctx); // v3.0 alpha: 升级路径诊断
  registerBriefingHandlers(ctx); // v3.0 alpha: 早报设置 + 预览
  registerCliPackagesHandlers(ctx); // v3.2: CLI 包 (npm/pip/brew) 版本监控
  registerChangelogSummaryHandlers(ctx); // A1: changelog 摘要
  registerAiFeedbackHandlers(ctx); // A8: AI 反馈闭环
  registerTokenBudgetHandlers(ctx); // P71: token 预算
  registerConfigPortabilityHandlers({
    ...ctx,
    dialog: require("electron").dialog,
  }); // P61: 配置导入导出 (首次引入 electron dialog)
  registerSelfUpdateHandlers({
    ...ctx,
    controller: ctx.selfUpdateController ? ctx.selfUpdateController() : null,
  }); // P52: 自更新 IPC (controller 由 bootstrap 注入, 未注入则不注册任何 handler)
  registerVersionsOverviewHandlers(ctx); // Task 15: overview 5 数据源 + command palette
  registerThemeHandlers(ctx); // P10: 主进程 ↔ renderer 主题桥接 (托盘切换 + system 同步)
  registerLeaderboardHandlers({
    ...ctx,
    dialog: require("electron").dialog,
    BrowserWindow: require("electron").BrowserWindow,
    electronApp: require("electron").app,
  }); // AI 榜单排名 (Arena + Artificial Analysis + 兜底链 + CSV 导出)
  registerFinanceHandlers(ctx); // 财经新闻 + 行情（P0）
  registerVaultHandlers(ctx); // 密钥存储 (v2.83 底层保留)：GitHub token 等 key 加密存取
}

