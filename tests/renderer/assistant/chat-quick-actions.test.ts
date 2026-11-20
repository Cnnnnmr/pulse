import { describe, expect, it } from "vitest";
import { getQuickActionsForNav } from "../../../src/renderer/assistant/chat-quick-actions";

describe("chat-quick-actions tier15", () => {
  it("prioritizes updates on versions nav", () => {
    const actions = getQuickActionsForNav("versions");
    expect(actions[0]?.id).toBe("updates");
    expect(actions[1]?.id).toBe("check");
  });

  it("caps action count (总池只剩 4 个, 上限不再触发)", () => {
    expect(getQuickActionsForNav("home", 5)).toHaveLength(4);
  });
});
