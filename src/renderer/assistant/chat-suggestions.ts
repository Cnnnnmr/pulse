/**
 * 按当前 nav 动态推荐话术
 */
import { DIGEST_QUERY_PROMPT } from "../../shared/digest-labels.ts";
export function getChatSuggestions(activeNav: string): string[] {
  const base = ["有哪些应用需要更新？"];
  switch (activeNav) {
    case "news":
      return [
        DIGEST_QUERY_PROMPT,
        "解读这篇财经新闻",
        "总结这篇 IT 资讯",
        "帮我搜一条新闻",
        ...base,
      ];
    case "versions":
      return [
        "检查一下更新",
        "把所有有更新的都升了",
        "明天上午9点提醒我开会",
        "帮我搜索 Chrome",
        ...base,
      ];
    case "github":
      return ["哪些 GitHub 项目有新 release？", "打开 GitHub 页", ...base];
    case "codex-accounts":
      return ["当前有哪些 Codex 账号？", "打开 Codex 账号管理", ...base];
    case "home":
      return [
        DIGEST_QUERY_PROMPT,
        "我有什么提醒？",
        ...base,
      ];
    default:
      return [
        DIGEST_QUERY_PROMPT,
        "我有什么待办提醒？",
        "帮我搜索 Chrome",
        ...base,
      ];
  }
}
