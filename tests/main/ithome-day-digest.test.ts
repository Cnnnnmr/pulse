/**
 * tests/main/ithome-day-digest.test.ts
 *
 * v3.7 day digest 单测 — buildDayDigestMessages / 缓存 / 持久化.
 * LLM mock: shared-llm.chatCompletion 是可写属性, 直接 stub.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const { requireMain, requireAi } = require("../_setup/require-main.cjs");
const dayDigest = requireMain("ithome/day-digest");
const sharedLlm = requireAi("shared-llm");

function tmpStatePath() {
  const dir = join(tmpdir(), `pulse-dd-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return join(dir, "state.json");
}

function seedArticles(statePath, dateKey, count) {
  const count2 = count || 3;
  const articles = {};
  for (let i = 0; i < count2; i++) {
    articles["id-" + i] = {
      id: "id-" + i,
      dateKey,
      title: "新闻标题 " + i,
      excerpt: "第 " + i + " 条新闻摘要，用于日报聚合测试。",
      pubDate: dateKey + "T0" + i + ":30:00+08:00",
      fetchedAt: Date.now(),
    };
  }
  writeFileSync(statePath, JSON.stringify({
    ithome_news: { ts: Date.now(), articles, summaries: {}, favorites: {}, dayStats: {}, dayDigests: {} },
  }));
}

describe("ithome day digest", () => {
  let statePath;
  beforeEach(() => {
    statePath = tmpStatePath();
    sharedLlm.chatCompletion = vi.fn(async () => ({
      ok: true,
      text: "[今日总览] 测试日报正文。",
      totalTokens: 100,
    }));
  });

  it("无文章 -> ok:false no_articles", async () => {
    const r = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("no_articles");
  });

  it("dateKey 缺失 -> invalid_args", async () => {
    const r = await dayDigest.generateDayDigest({});
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("invalid_args");
  });

  it("正常生成 -> text + articleCount, LLM 收到 system+user", async () => {
    seedArticles(statePath, "2026-11-29");
        const r = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    expect(r.ok).toBe(true);
    expect(r.cached).toBe(false);
    expect(r.articleCount).toBe(3);
    expect(r.text).toContain("今日总览");
    expect(sharedLlm.chatCompletion).toHaveBeenCalledTimes(1);
    const messages = sharedLlm.chatCompletion.mock.calls[0][0];
    expect(messages[0].role).toBe("system");
    expect(messages[1].content).toContain("2026-11-29");
    expect(messages[1].content).toContain("新闻标题 0");
  });

  it("第二次调用走缓存 (contentHash 命中, 不再调 LLM)", async () => {
    seedArticles(statePath, "2026-11-29");
    const first = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    expect(first.cached).toBe(false);
    const mock = sharedLlm.chatCompletion;
    const second = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    expect(second.cached).toBe(true);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("force -> 重新生成 (缓存命中也重算)", async () => {
    seedArticles(statePath, "2026-11-29");
    await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    sharedLlm.chatCompletion.mockClear();
    const r = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath, force: true });
    expect(r.cached).toBe(false);
    expect(sharedLlm.chatCompletion).toHaveBeenCalledTimes(1);
  });

  it("文章变化 -> contentHash 失效, 重新生成", async () => {
    seedArticles(statePath, "2026-11-29");
    await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    seedArticles(statePath, "2026-11-29", 5);
    const r = await dayDigest.generateDayDigest({ dateKey: "2026-11-29", statePath });
    expect(r.cached).toBe(false);
    expect(r.articleCount).toBe(5);
  });

  it("saveDayDigest/getDayDigest roundtrip", () => {
    dayDigest.saveDayDigest("2026-11-29", { text: "T", contentHash: "h", generatedAt: 1 }, statePath);
    expect(dayDigest.getDayDigest("2026-11-29", statePath).text).toBe("T");
    expect(dayDigest.getDayDigest("other", statePath)).toBeNull();
  });

  it("buildDayDigestMessages: 80 条截断 + excerpt 80 字截断", () => {
    const arts = [];
    for (let i = 0; i < 90; i++) {
      arts.push({
        id: "a" + i,
        title: "T" + i,
        excerpt: "x".repeat(100),
        pubDate: "2026-11-29T08:00:00+08:00",
      });
    }
    const messages = dayDigest.buildDayDigestMessages("2026-11-29", arts);
    const user = messages[1].content;
    const numbered = user.split("\n").filter((l) => /^\d+\. /.test(l));
    expect(numbered.length).toBe(80);
    const first = numbered[0];
    expect(first.length).toBeLessThan(110);
  });
});

