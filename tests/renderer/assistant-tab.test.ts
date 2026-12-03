import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NAV_REGISTRY, NAV_KEYS_LIST } from "../../src/shared/nav-keys.ts";

const repoRoot = resolve(__dirname, "../..");

describe("assistant tab", () => {
  it("registers assistant as a top-level nav", () => {
    expect(NAV_KEYS_LIST).toContain("assistant");
    expect(NAV_REGISTRY.find((entry) => entry.key === "assistant")?.label).toBe(
      "AI 助手",
    );
  });

  it("keeps the global FAB entry in App", () => {
    const app = readFileSync(resolve(repoRoot, "src/renderer/App.tsx"), "utf8");
    expect(app).toContain("<GlobalChatFab />");
  });

  it("loads assistant drawer inline as the tab panel", () => {
    const source = readFileSync(
      resolve(repoRoot, "src/renderer/components/LazyNavPanel.tsx"),
      "utf8",
    );
    expect(source).toContain('assistant: () =>');
    expect(source).toContain('<m.GlobalChatDrawer inline />');
  });
});
