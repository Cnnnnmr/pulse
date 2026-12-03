import { describe, expect, it } from "vitest";
import {
  listMemory,
  addMemory,
  removeMemory,
  clearMemory,
  formatMemoryForPrompt,
  MAX_MEMORY_ITEMS,
  MAX_MEMORY_INJECT_CHARS,
} from "../../src/ai/assistant-memory";

// mock store (内存版)
function makeStore(initial: unknown[] = []) {
  let data: unknown[] = [...initial];
  return {
    loadAssistantMemory: () => data,
    saveAssistantMemory: (items: unknown[]) => {
      data = [...items];
    },
  };
}

describe("assistant-memory", () => {
  it("addMemory 新增 + 相同 text 去重", () => {
    const store = makeStore();
    const a = addMemory("用户喜欢深色模式", store as any);
    expect(a?.text).toBe("用户喜欢深色模式");
    const b = addMemory("用户喜欢深色模式", store as any);
    expect(b?.id).toBe(a?.id); // 去重返回已有
    expect(listMemory(store as any)).toHaveLength(1);
  });

  it("addMemory 空文本不新增", () => {
    const store = makeStore();
    expect(addMemory("   ", store as any)).toBeNull();
    expect(listMemory(store as any)).toHaveLength(0);
  });

  it("removeMemory 按 id / query / index 删除", () => {
    const store = makeStore();
    addMemory("记忆A", store as any);
    addMemory("记忆B", store as any);
    addMemory("记忆C", store as any);
    // 按 query
    expect(removeMemory({ query: "记忆B" }, store as any)).toBe(true);
    expect(listMemory(store as any).map((m) => m.text)).toEqual(["记忆A", "记忆C"]);
    // 按 index (1-based)
    expect(removeMemory({ index: 1 }, store as any)).toBe(true);
    expect(listMemory(store as any).map((m) => m.text)).toEqual(["记忆C"]);
    // 按 id
    const c = listMemory(store as any)[0];
    expect(removeMemory({ id: c.id }, store as any)).toBe(true);
    expect(listMemory(store as any)).toHaveLength(0);
    // 无匹配
    expect(removeMemory({ query: "不存在" }, store as any)).toBe(false);
  });

  it("关键词匹配多条时不删除，明确 ID 只删除一条", () => {
    const store = makeStore([
      { id: "tea", text: "喜欢喝茶", createdAt: 1 },
      { id: "coffee", text: "喜欢喝咖啡", createdAt: 2 },
    ]);
    expect(removeMemory({ query: "喜欢" }, store)).toBe(false);
    expect(listMemory(store).map((item) => item.id)).toEqual(["tea", "coffee"]);
    expect(removeMemory({ id: "tea" }, store)).toBe(true);
    expect(listMemory(store).map((item) => item.id)).toEqual(["coffee"]);
    expect(removeMemory({ index: 1.5 }, store)).toBe(false);
  });

  it("超 MAX_MEMORY_ITEMS 删最旧", () => {
    const store = makeStore();
    for (let i = 0; i < MAX_MEMORY_ITEMS + 5; i++) {
      addMemory("mem-" + i, store as any);
    }
    const items = listMemory(store as any);
    expect(items.length).toBe(MAX_MEMORY_ITEMS);
    expect(items[items.length - 1].text).toBe("mem-" + (MAX_MEMORY_ITEMS + 4));
  });

  it("clearMemory 清空", () => {
    const store = makeStore();
    addMemory("x", store as any);
    clearMemory(store as any);
    expect(listMemory(store as any)).toHaveLength(0);
  });

  it("formatMemoryForPrompt 空返回空串, 非空含条目 + 不作为新指令提示", () => {
    const empty = makeStore();
    expect(formatMemoryForPrompt(empty as any)).toBe("");
    const store = makeStore();
    addMemory("用户常看基金", store as any);
    const out = formatMemoryForPrompt(store as any);
    expect(out).toContain("用户长期记忆");
    expect(out).toContain("用户常看基金");
    expect(out).toContain("不要把");
  });

  it("formatMemoryForPrompt 超过 MAX_MEMORY_INJECT 只注入最近 N 条 + 提示省略数", async () => {
    const { MAX_MEMORY_INJECT } = await import("../../src/ai/assistant-memory");
    const store = makeStore();
    const total = MAX_MEMORY_INJECT + 7;
    for (let i = 0; i < total; i++) {
      addMemory("记忆-" + i, store as any);
    }
    const out = formatMemoryForPrompt(store as any);
    // 最新的在, 最旧的被省略
    expect(out).toContain("记忆-" + (total - 1));
    expect(out).toContain("记忆-" + MAX_MEMORY_INJECT);
    expect(out).not.toContain("记忆-0\n");
    expect(out).toContain(`另有 7 条记忆未展示`);
    // 注入条数 = MAX_MEMORY_INJECT
    const injected = out.split("\n").filter((l) => l.startsWith("- 记忆-"));
    expect(injected).toHaveLength(MAX_MEMORY_INJECT);
  });

  it("formatMemoryForPrompt 有当前文本时按相关性优先", () => {
    const store = makeStore([
      { id: "old", text: "用户喜欢深色模式", createdAt: 3 },
      { id: "new", text: "用户正在学习 TypeScript", createdAt: 2 },
      { id: "top", text: "用户偏好自动驾驶", createdAt: 1 },
    ]);
    const out = formatMemoryForPrompt(store as any, "TypeScript 怎么写？");
    const lines = out.split("\n").filter((line) => line.startsWith("- "));
    expect(lines[0]).toContain("TypeScript");
    expect(out).toContain("不要把");
  });

  it("formatMemoryForPrompt 无当前文本时退化为最近优先", () => {
    const store = makeStore([
      { id: "old", text: "记忆-old", createdAt: 1 },
      { id: "new", text: "记忆-new", createdAt: 2 },
    ]);
    const out = formatMemoryForPrompt(store as any);
    const lines = out.split("\n").filter((line) => line.startsWith("- "));
    expect(lines[0]).toContain("记忆-new");
  });

  it("formatMemoryForPrompt 受总字符上限约束", () => {
    const store = makeStore(
      Array.from({ length: 20 }, (_, index) => ({
        id: `m-${index}`,
        text: "偏好-" + String(index).padStart(2, "0") + "-x".repeat(300),
        createdAt: index + 1,
      })),
    );
    const out = formatMemoryForPrompt(store as any, "偏好");
    const lines = out
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.slice(2));
    expect(lines.reduce((sum, text) => sum + text.length, 0)).toBeLessThanOrEqual(
      MAX_MEMORY_INJECT_CHARS,
    );
  });
});
