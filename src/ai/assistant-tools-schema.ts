/**
 * src/ai/assistant-tools-schema.ts
 *
 * Function Calling 工具 schema（OpenAI tools / Anthropic tools 共用描述）.
 */
import { NAV_REGISTRY } from "../shared/nav-keys";
import { PULSE_URI_CHEATSHEET } from "../shared/pulse-href";
import { DIGEST_UI_TITLE } from "../shared/digest-labels";

type JsonSchema = Record<string, unknown>;

function obj(
  props: Record<string, JsonSchema>,
  required: string[] = [],
): JsonSchema {
  return { type: "object", properties: props, required };
}

const NAV_ENUM = ["home", ...NAV_REGISTRY.map((e) => e.key)];

export const ASSISTANT_TOOL_DEFS: Array<{
  name: string;
  description: string;
  parameters: JsonSchema;
}> = [
  {
    name: "pulse_open",
    description:
      "【推荐】Pulse UI 深链跳转。打开/跳转/详情页优先用此工具。href 为 pulse:// URI。速查：\n" +
      PULSE_URI_CHEATSHEET,
    parameters: obj({
      href: {
        type: "string",
        description:
          "pulse:// URI，如 pulse://nav/versions、pulse://movies/detail?title=八仙、pulse://overlay/search",
      },
    }, ["href"]),
  },
  {
    name: "navigate",
    description: "切换 Pulse 页面（可用 pulse_open 代替）",
    parameters: obj({
      nav: { type: "string", enum: NAV_ENUM, description: "目标模块" },
      route: { type: "string", enum: ["library", "settings", "diagnostics"], description: "版本检查子路由" },
      subTab: { type: "string", enum: ["ithome", "finance", "wechat-hot"], description: "新闻子 tab" },
    }, ["nav"]),
  },
  { name: "open_search", description: "打开全局搜索 (Cmd+K)", parameters: obj({}) },
  { name: "trigger_check", description: "触发 App 版本检查", parameters: obj({}) },
  {
    name: "open_settings",
    description: "打开设置页",
    parameters: obj({
      tab: { type: "string", enum: ["ai", "general"] },
    }),
  },
  {
    name: "open_digest",
    description: `打开${DIGEST_UI_TITLE}抽屉（含应用更新/热搜/资讯/用量）`,
    parameters: obj({}),
  },
  {
    name: "open_reminders",
    description: "打开提醒事项弹窗",
    parameters: obj({}),
  },
  { name: "query_apps", description: "查询已监控 App 更新状态", parameters: obj({}) },
  {
    name: "search",
    description: "全局搜索应用/新闻等",
    parameters: obj({
      q: { type: "string", description: "搜索关键词" },
      source: { type: "string", enum: ["app", "news", "reminder", "ai-task"] },
    }, ["q"]),
  },
  { name: "list_nav", description: "列出可导航模块", parameters: obj({}) },
  {
    name: "query_digest",
    description:
      `查询${DIGEST_UI_TITLE}：汇总今日变化（应用可升级、微博热搜、IT 头条、AI 用量）。用户说要点/早报/日报/今天有什么变化时用；不是单独拉新闻列表`,
    parameters: obj({}),
  },
  {
    name: "query_leaderboard",
    description: "查询 AI 模型榜单排名",
    parameters: obj({
      category: { type: "string", enum: ["text", "vision", "code"] },
      limit: { type: "number" },
    }),
  },
  {
    name: "open_search_result",
    description: "跳转到搜索结果",
    parameters: obj({
      source: { type: "string", enum: ["app", "news", "reminder", "ai-task"] },
      nativeId: { type: "string" },
    }, ["source", "nativeId"]),
  },
  {
    name: "upgrade_app",
    description: "升级指定应用到最新版本（需用户确认）",
    parameters: obj({
      appName: { type: "string", description: "应用名称，如 Chrome" },
    }, ["appName"]),
  },
  {
    name: "bulk_upgrade_all",
    description: "批量升级所有有更新的应用（需用户确认）",
    parameters: obj({}),
  },
  {
    name: "query_github",
    description: "查询已收录 GitHub 项目及新版本",
    parameters: obj({}),
  },
  {
    name: "query_ai_usage",
    description: "查询 AI 编程套餐用量（Minimax / GLM）",
    parameters: obj({}),
  },
  {
    name: "query_reminders",
    description: "查询待办提醒事项",
    parameters: obj({}),
  },
  {
    name: "create_reminder",
    description: "创建提醒事项（需用户确认）",
    parameters: obj({
      title: { type: "string", description: "提醒标题" },
      triggerAt: {
        type: "string",
        description: "触发时间：ISO 8601 或相对 +1h / +1d / +30m",
      },
      repeat: {
        type: "string",
        enum: ["once", "daily", "weekdays", "weekly"],
      },
      weekday: { type: "number", description: "weekly 时 0=周日…6=周六" },
    }, ["title", "triggerAt"]),
  },
  {
    name: "interpret_finance",
    description: "AI 解读财经新闻（结构化摘要/情绪/影响）",
    parameters: obj({
      id: { type: "string", description: "文章 id，省略则用当前页选中" },
      title: { type: "string", description: "标题关键词搜索" },
      force: { type: "boolean", description: "忽略缓存重新解读" },
    }),
  },
  {
    name: "summarize_ithome",
    description: "AI 摘要 IT 之家资讯文章",
    parameters: obj({
      id: { type: "string", description: "文章 id" },
      title: { type: "string", description: "标题关键词搜索" },
      force: { type: "boolean", description: "忽略缓存重新生成" },
    }),
  },
  {
    name: "open_movie_detail",
    description: "打开电影详情页（场次/简介）",
    parameters: obj({
      title: { type: "string", description: "片名关键词，如 八仙" },
      movieId: { type: "string", description: "电影 id（已知时优先）" },
    }),
  },
  {
    name: "open_finance_article",
    description: "打开财经新闻文章详情",
    parameters: obj({
      title: { type: "string", description: "标题关键词" },
      id: { type: "string", description: "文章 id" },
    }),
  },
  {
    name: "open_ithome_article",
    description: "打开 IT 之家资讯文章详情",
    parameters: obj({
      title: { type: "string", description: "标题关键词" },
      id: { type: "string", description: "文章 id" },
    }),
  },
  {
    name: "query_movies",
    description: "查询热映/即将上映电影片单",
    parameters: obj({
      mode: {
        type: "string",
        enum: ["now", "coming", "all"],
        description: "热映 / 待映 / 全部",
      },
    }),
  },
  {
    name: "query_concerts",
    description: "查询已监控演出/演唱会的票价与场次",
    parameters: obj({}),
  },
  {
    name: "open_concerts",
    description: "打开演出票价监控页面",
    parameters: obj({}),
  },
  {
    name: "add_concert_watch",
    description: "添加票牛/摩天轮/更多票链接到演出监控",
    parameters: obj({
      url: { type: "string", description: "演出详情页 URL" },
    }, ["url"]),
  },
  {
    name: "remove_concert_watch",
    description: "从演出监控列表移除一场演出",
    parameters: obj({
      id: { type: "string", description: "watch id" },
      title: { type: "string", description: "演出标题关键词" },
    }),
  },
  {
    name: "refresh_concerts",
    description: "刷新已监控演出的票价与场次数据",
    parameters: obj({}),
  },
  {
    name: "remember_fact",
    description: "把用户要求记住的偏好/事实写入长期记忆（跨会话保留）。用户说「记住/记一下/记住X」时用",
    parameters: obj(
      {
        fact: { type: "string", description: "要记住的内容（简洁一句话）" },
      },
      ["fact"],
    ),
  },
  {
    name: "forget_fact",
    description: "从长期记忆删除一条（按 id / 文本关键词 / 显示序号）。用户说「忘掉/删掉记忆X」时用。关键词命中多条时不删除，会提示先用 list_memory 查候选再按 id 删",
    parameters: obj({
      id: { type: "string", description: "记忆 id（已知时优先）" },
      query: { type: "string", description: "文本关键词（模糊匹配；唯一命中才删除）" },
      index: { type: "number", description: "显示序号（1-based 整数）" },
    }),
  },
  {
    name: "list_memory",
    description: "列出用户长期记忆",
    parameters: obj({}),
  },
];

export function toOpenAiTools() {
  return ASSISTANT_TOOL_DEFS.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

export function toAnthropicTools() {
  return ASSISTANT_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));
}

export const TOOL_NAMES = new Set(ASSISTANT_TOOL_DEFS.map((t) => t.name));

export type ToolCallValidation =
  | { valid: true }
  | { valid: false; reason: string };

/**
 * P0-3: 工具调用执行前统一校验 — tool 名白名单 + required + enum + 基础类型.
 * 所有来自模型输出 / 注入数据的 action 必须过这关, 防止越界 tool 名与被越权参数执行.
 * 空字符串的可选字段视为「未提供」, 避免误杀.
 */
export function validateToolCall(tool: unknown, params: unknown): ToolCallValidation {
  if (typeof tool !== "string" || !TOOL_NAMES.has(tool)) {
    return { valid: false, reason: `unknown_tool:${String(tool)}` };
  }
  const def = ASSISTANT_TOOL_DEFS.find((d) => d.name === tool);
  if (!def) return { valid: false, reason: `no_def:${tool}` };

  const p = def.parameters as {
    properties?: Record<string, { type?: string; enum?: unknown[] }>;
    required?: string[];
  };
  const obj =
    params && typeof params === "object" && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};

  for (const key of p.required || []) {
    const v = obj[key];
    if (v === undefined || v === null || v === "") {
      return { valid: false, reason: `missing_required:${tool}.${key}` };
    }
  }

  const props = p.properties || {};
  for (const [key, raw] of Object.entries(props)) {
    const v = obj[key];
    if (v === undefined || v === null || v === "") continue;
    const s = raw as { type?: string; enum?: unknown[] };
    if (Array.isArray(s.enum) && s.enum.length > 0 && !s.enum.includes(v)) {
      return { valid: false, reason: `invalid_enum:${tool}.${key}` };
    }
    if (s.type === "string" && typeof v !== "string") {
      return { valid: false, reason: `invalid_type:${tool}.${key}` };
    }
    if (s.type === "number" && typeof v !== "number") {
      return { valid: false, reason: `invalid_type:${tool}.${key}` };
    }
    if (s.type === "boolean" && typeof v !== "boolean") {
      return { valid: false, reason: `invalid_type:${tool}.${key}` };
    }
  }

  return { valid: true };
}
