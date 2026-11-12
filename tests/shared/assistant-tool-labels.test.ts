import { describe, expect, it } from "vitest";
import {
  formatToolStatusMessage,
  ASSISTANT_TOOL_STATUS,
} from "../../src/shared/assistant-tool-labels";

describe("assistant-tool-labels", () => {
  it("formatToolStatusMessage handles single and multiple tools", () => {
    expect(formatToolStatusMessage(["query_apps"])).toBe("正在查询应用更新…");
    expect(formatToolStatusMessage(["query_apps", "query_github"])).toBe(
      "正在查询：应用更新、GitHub 项目…",
    );
    expect(formatToolStatusMessage([])).toBe("正在查询…");
  });

  it("covers main assistant tools", () => {
    expect(ASSISTANT_TOOL_STATUS.query_github).toBeTruthy();
    expect(ASSISTANT_TOOL_STATUS.query_ai_usage).toBeTruthy();
  });
});
