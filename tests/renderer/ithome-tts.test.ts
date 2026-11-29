/**
 * tests/renderer/ithome-tts.test.ts
 *
 * v3.7 TTS 引擎单测 — 切块逻辑 + 状态机 (无 speechSynthesis 环境下 graceful).
 */
import { describe, expect, it } from "vitest";
import {
  buildSpeechChunks,
  ttsState,
  speakArticle,
  stopTts,
  setTtsContinuous,
  setTtsRate,
  setTtsAdvanceHandler,
} from "../../src/renderer/ithome/tts.ts";

describe("buildSpeechChunks", () => {
  it("短文单块, 标题并入第一块", () => {
    const chunks = buildSpeechChunks("标题", ["第一段。", "第二段。"]);
    expect(chunks).toEqual(["标题\n第一段。\n第二段。"]);
  });

  it("空段落 -> 只读标题", () => {
    expect(buildSpeechChunks("标题", [])).toEqual(["标题"]);
  });

  it("标题也空 -> 空数组 (speakArticle 返 false)", () => {
    expect(buildSpeechChunks("", [])).toEqual([]);
  });

  it("超长按段落切多块, 单块不超上限", () => {
    const paras = [];
    for (let i = 0; i < 40; i++) paras.push("段".repeat(200));
    const chunks = buildSpeechChunks("标题", paras, 1000);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000 + 201);
    expect(chunks[0].startsWith("标题")).toBe(true);
  });
});

describe("TTS 状态机 (无 speechSynthesis)", () => {
  it("初始 idle", () => {
    expect(ttsState.value.status).toBe("idle");
  });

  it("无 speechSynthesis -> speakArticle 返 false 且状态保持 idle", () => {
    const ok = speakArticle("a1", "标题", ["正文"]);
    expect(ok).toBe(false);
    expect(ttsState.value.status).toBe("idle");
  });

  it("stopTts 重置状态", () => {
    ttsState.value = { ...ttsState.value, status: "speaking", articleId: "a1", chunkIndex: 2, chunkCount: 3 };
    stopTts();
    expect(ttsState.value.status).toBe("idle");
    expect(ttsState.value.articleId).toBeNull();
    expect(ttsState.value.chunkIndex).toBe(0);
  });

  it("setTtsContinuous / setTtsRate 更新并 clamp", () => {
    setTtsContinuous(true);
    expect(ttsState.value.continuous).toBe(true);
    setTtsRate(9);
    expect(ttsState.value.rate).toBe(2);
    setTtsRate(0.1);
    expect(ttsState.value.rate).toBe(0.5);
    setTtsRate(1);
    setTtsContinuous(false);
  });

  it("advance handler 注册/清理", () => {
    let called = false;
    setTtsAdvanceHandler(() => {
      called = true;
      return true;
    });
    setTtsAdvanceHandler(() => true);
    setTtsAdvanceHandler(null);
    expect(called).toBe(false);
  });
});
