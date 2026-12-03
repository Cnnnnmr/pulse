import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(__dirname, "../..");

describe("assistant second batch source guards", () => {
  it("agent gates multimodal protocol by provider image support", () => {
    const source = readFileSync(
      resolve(repoRoot, "src/ai/assistant-agent.ts"),
      "utf8",
    );
    expect(source).toContain("providerSupportsImage");
    expect(source).toMatch(/supportsImage && resolvedCfg\.ok/);
  });
});
