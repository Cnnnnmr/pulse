import { describe, expect, it } from "vitest";
import {
  buildPageContextEntities,
  formatPageEntitiesForPrompt,
} from "../../src/shared/page-context-structured";

describe("page-context-structured", () => {
  it("formatPageEntitiesForPrompt emits JSON and id hint", () => {
    const entities = buildPageContextEntities({
      activeNav: "news",
      route: "news",
      selection: {
        ithomeArticle: { id: "a1" },
      },
    });
    const block = formatPageEntitiesForPrompt(entities);
    expect(block).toContain("pageEntities=");
    expect(block).toContain('"id":"a1"');
    expect(block).toContain("ithomeArticle.id");
  });
});
