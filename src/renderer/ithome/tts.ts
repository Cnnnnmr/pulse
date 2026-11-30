/**
 * src/renderer/ithome/tts.ts
 *
 * v3.7: IT 新闻语音朗读引擎 (Web Speech API, renderer 本地, 不走 main).
 *
 * 设计:
 *  - 正文按段落切块 (单块 <=6000 字符, 规避长 utterance 失真), 顺序播报;
 *  - 「连续阅读」: 一篇读完 -> 触发 advanceHandler (NewsView 注册, 选中下一条)
 *    -> NewsReader 检测到 awaiting-next + 新文章就绪后自动续读;
 *  - 偏好 (连续阅读/语速) 持久化 localStorage.
 */
import { signal } from "@preact/signals";

export type TtsStatus = "idle" | "speaking" | "paused" | "awaiting-next";

export type TtsState = {
  status: TtsStatus;
  articleId: string | null;
  articleTitle: string;
  continuous: boolean;
  rate: number;
  chunkIndex: number;
  chunkCount: number;
};

const STORAGE_KEY = "pulse.ithome.tts.v1";
const MAX_CHUNK_CHARS = 6000;

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const rate = typeof parsed.rate === "number" ? parsed.rate : 1;
      return {
        continuous: parsed.continuous === true,
        rate: Math.min(2, Math.max(0.5, rate)),
      };
    }
  } catch {
    /* noop */
  }
  return { continuous: false, rate: 1 };
}

function savePrefs(state: TtsState) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ continuous: state.continuous, rate: state.rate }),
    );
  } catch {
    /* noop */
  }
}

const prefs = loadPrefs();

export const ttsState = signal<TtsState>({
  status: "idle",
  articleId: null,
  articleTitle: "",
  continuous: prefs.continuous,
  rate: prefs.rate,
  chunkIndex: 0,
  chunkCount: 0,
});

/** v3.7.1: 助手 read_ithome_aloud 的自动朗读请求 — NewsReader 消费 (正文就绪后开播) */
export const ttsAutoplayRequest = signal<{ id: string; ts: number } | null>(null);

/** 助手「读给我听」入口: 记录请求, 由 NewsReader 在正文就绪时真正开播 */
export function requestTtsAutoplay(articleId: string) {
  const id = String(articleId || "").trim();
  if (!id) return false;
  ttsAutoplayRequest.value = { id, ts: Date.now() };
  return true;
}

function getSynth(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  return window.speechSynthesis || null;
}

function pickVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  try {
    const voices = synth.getVoices() || [];
    const zh = voices.filter((v) => String(v.lang || "").toLowerCase().startsWith("zh"));
    if (zh.length === 0) return null;
    const preferred =
      zh.find((v) => /tingting|ting-ting|sinji|meijia/i.test(v.name)) ||
      zh.find((v) => String(v.lang).toLowerCase() === "zh-cn") ||
      zh[0];
    return preferred || null;
  } catch {
    return null;
  }
}

/** 朗读文本切块: 标题并入第一块, 之后按段落累积, 单块不超过 maxChars */
export function buildSpeechChunks(title: unknown, paragraphs: unknown, maxChars?: number): string[] {
  const cap = typeof maxChars === "number" && maxChars > 0 ? maxChars : MAX_CHUNK_CHARS;
  const paras = (Array.isArray(paragraphs) ? paragraphs : []).map((p: unknown) => String(p || "").trim()).filter(Boolean);
  if (paras.length === 0) return title ? [String(title)] : [];
  const chunks = [];
  let buf = [String(title || "").trim()].filter(Boolean);
  let len = buf.join("\n").length;
  for (const p of paras) {
    if (len + p.length > cap && buf.length > 0) {
      chunks.push(buf.join("\n"));
      buf = [];
      len = 0;
    }
    buf.push(p);
    len += p.length + 1;
  }
  if (buf.length > 0) chunks.push(buf.join("\n"));
  return chunks;
}

/** 朗读 generation — stop/speak 递增, 过期回调 (cancel 触发的 onend/onerror) 直接丢弃 */
let speakGen = 0;
let chunks: string[] = [];
let advanceHandler: (() => boolean) | null = null;

export function setTtsAdvanceHandler(fn: (() => boolean) | null) {
  advanceHandler = typeof fn === "function" ? fn : null;
}

function patchState(partial: Partial<TtsState>) {
  ttsState.value = { ...ttsState.value, ...partial };
}

function handleEnded() {
  if (ttsState.value.continuous && advanceHandler) {
    const advanced = advanceHandler();
    if (advanced) {
      patchState({ status: "awaiting-next" });
      return;
    }
  }
  stopTts();
}

function speakChunk(index: number, gen: number) {
  const synth = getSynth();
  if (!synth) {
    patchState({ status: "idle", chunkCount: 0 });
    return;
  }
  const text = chunks[index];
  if (typeof text !== "string" || !text) {
    handleEnded();
    return;
  }
  const utter = new SpeechSynthesisUtterance(text);
  utter.rate = ttsState.value.rate;
  utter.lang = "zh-CN";
  const voice = pickVoice(synth);
  if (voice) utter.voice = voice;
  utter.onend = () => {
    if (gen !== speakGen) return;
    if (index < chunks.length - 1) {
      patchState({ chunkIndex: index + 1 });
      speakChunk(index + 1, gen);
    } else {
      handleEnded();
    }
  };
  utter.onerror = (event) => {
    if (gen !== speakGen) return;
    // interrupted/canceled 多来自我们自己的 cancel, 忽略
    const errName = event && event.error;
    if (errName === "interrupted" || errName === "canceled") return;
    stopTts();
  };
  synth.speak(utter);
}

export function speakArticle(articleId: string, title: string, paragraphs: string[]): boolean {
  const synth = getSynth();
  if (!synth) return false;
  const id = String(articleId || "").trim();
  if (!id) return false;
  const nextChunks = buildSpeechChunks(title, paragraphs);
  if (nextChunks.length === 0) return false;
  speakGen += 1;
  const gen = speakGen;
  chunks = nextChunks;
  synth.cancel();
  patchState({
    status: "speaking",
    articleId: id,
    articleTitle: String(title || "").slice(0, 60),
    chunkIndex: 0,
    chunkCount: chunks.length,
  });
  speakChunk(0, gen);
  return true;
}

/** 切换文章/卸载/手动停止 */
export function stopTts() {
  speakGen += 1;
  chunks = [];
  const synth = getSynth();
  if (synth) synth.cancel();
  patchState({ status: "idle", articleId: null, articleTitle: "", chunkIndex: 0, chunkCount: 0 });
}

export function pauseTts() {
  const synth = getSynth();
  if (!synth || ttsState.value.status !== "speaking") return;
  synth.pause();
  patchState({ status: "paused" });
}

export function resumeTts() {
  const synth = getSynth();
  if (!synth || ttsState.value.status !== "paused") return;
  synth.resume();
  patchState({ status: "speaking" });
}

export function setTtsContinuous(enabled: boolean) {
  patchState({ continuous: enabled === true });
  savePrefs(ttsState.value);
}

export function setTtsRate(rate: number) {
  const n = typeof rate === "number" && Number.isFinite(rate) ? rate : 1;
  const clamped = Math.min(2, Math.max(0.5, n));
  patchState({ rate: clamped });
  savePrefs(ttsState.value);
}
