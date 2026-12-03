import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildAssistantSystemPrompt } from "../../../src/ai/assistant-prompt.ts";
import { getChatSuggestions } from "../../../src/renderer/assistant/chat-suggestions.ts";
import { getQuickActionsForNav } from "../../../src/renderer/assistant/chat-quick-actions.ts";

const repoRoot = resolve(__dirname, "../../..");

describe("assistant first batch cleanup", () => {
  it("does not advertise retired modules in system prompt", () => {
    const fc = buildAssistantSystemPrompt({ useFunctionCalling: true });
    const xml = buildAssistantSystemPrompt({ useFunctionCalling: false });
    for (const prompt of [fc, xml]) {
      expect(prompt).not.toContain("投资、AI 榜单");
      expect(prompt).not.toContain("基金异动");
      expect(prompt).not.toContain("AI 用量预警");
    }
  });

  it("does not suggest retired AI usage or leaderboard surfaces", () => {
    const all = [
      ...getChatSuggestions("home"),
      ...getChatSuggestions("versions"),
      ...getChatSuggestions("codex-accounts"),
    ];
    expect(all.join("\n")).not.toMatch(/Minimax 用量|AI 模型排名|投资\/基金/);
  });

  it("does not prioritize retired routes in quick actions", () => {
    const ids = getQuickActionsForNav("ai-leaderboard").map((a) => a.id);
    expect(ids).not.toContain("ai-leaderboard");
    expect(ids).not.toContain("ai-usage");
  });

  it("keeps queue empty copy within active modules", () => {
    const source = readFileSync(
      resolve(repoRoot, "src/renderer/assistant/AssistantQueuePanel.tsx"),
      "utf8",
    );
    expect(source).not.toContain("票价");
  });

  it("gates developer eval controls behind dev mode", () => {
    const source = readFileSync(
      resolve(repoRoot, "src/renderer/assistant/GlobalChatDrawer.tsx"),
      "utf8",
    );
    expect(source).toContain("{IS_DEV && uiTraceSummary && (");
  });
});
