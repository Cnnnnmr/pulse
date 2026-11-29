/**
 * src/renderer/ithome/NewsTtsBar.tsx
 *
 * v3.7: 语音朗读播放条 — 朗读中悬浮在阅读列底部: 暂停/继续/停止 + 连续阅读 + 语速.
 */
import { ttsState, pauseTts, resumeTts, stopTts, setTtsContinuous, setTtsRate } from "./tts.ts";

const RATES = [0.8, 1, 1.25, 1.5];

export function NewsTtsBar() {
  const st = ttsState.value;
  if (st.status === "idle") return null;
  const paused = st.status === "paused";
  return (
    <div class="ithome-tts-bar" role="status" aria-label="语音朗读控制条">
      <span class="ithome-tts-bar-title" title={st.articleTitle}>
        {st.status === "awaiting-next" ? "正在切下一篇…" : st.articleTitle || "正在朗读"}
      </span>
      <span class="ithome-tts-bar-progress">
        {st.chunkCount > 0 ? `${st.chunkIndex + 1}/${st.chunkCount}` : ""}
      </span>
      <span class="ithome-tts-bar-controls">
        <button
          type="button"
          class="ithome-tts-bar-btn"
          onClick={() => (paused ? resumeTts() : pauseTts())}
          disabled={st.status === "awaiting-next"}
        >
          {paused ? "继续" : "暂停"}
        </button>
        <button type="button" class="ithome-tts-bar-btn" onClick={() => stopTts()}>
          停止
        </button>
        <label class="ithome-tts-bar-continuous" title="读完自动读下一篇">
          <input
            type="checkbox"
            checked={st.continuous}
            onChange={(e: any) => setTtsContinuous((e.target as HTMLInputElement).checked)}
          />
          连续阅读
        </label>
        <select
          class="ithome-tts-bar-rate"
          aria-label="语速"
          value={String(st.rate)}
          onChange={(e: any) => setTtsRate(Number(e.currentTarget.value))}
        >
          {RATES.map((r) => (
            <option key={r} value={String(r)}>
              {r}x
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}

export default NewsTtsBar;
