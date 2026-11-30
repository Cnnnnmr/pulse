import { useEffect, useState } from "preact/hooks";
import {
  fetchIthomeArticleBody,
  ithomeFavorites,
  markIthomeRead,
  toggleIthomeFavorite,
} from "./store.ts";
import { formatArticleTime } from "./news-utils.ts";
import { IconExternalLink, IconRefresh, PinIcon } from "../components/icons.tsx";
import { NewsAnalysisPanel } from "./NewsAnalysisPanel.tsx";
import { ttsState, speakArticle, pauseTts, resumeTts, ttsAutoplayRequest } from "./tts.ts";

const MIN_USEFUL_BODY_CHARS = 200;

function bodyText(article: any) {
  return String(article?.body || article?.excerpt || "").trim();
}

function splitParagraphs(text: string) {
  return text
    .split(/\n{2,}|\r\n|\n/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function fetchReason(reason: string) {
  const labels: Record<string, string> = {
    article_not_found: "文章已过期，无法加载正文",
    fetch_failed: "正文加载失败，请稍后重试",
    parse_failed: "正文格式暂时无法解析",
    ipc_unavailable: "应用通信不可用，请重启后重试",
  };
  return labels[reason] || reason || "正文加载失败";
}

export function NewsReader({ article }: { article: any }) {
  const [bodyLoading, setBodyLoading] = useState(false);
  const [bodyError, setBodyError] = useState("");
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const body = bodyText(article);
  const favorited = !!ithomeFavorites.value[article?.id];

  useEffect(() => {
    let active = true;
    if (!article?.id || body.length >= MIN_USEFUL_BODY_CHARS) {
      setBodyLoading(false);
      return undefined;
    }
    setBodyLoading(true);
    setBodyError("");
    void fetchIthomeArticleBody(article.id)
      .then((result) => {
        if (!active || (result && result.ok)) return;
        setBodyError(fetchReason(result && result.reason));
      })
      .catch((error) => {
        if (active) setBodyError(error?.message || "正文加载失败");
      })
      .finally(() => {
        if (active) setBodyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [article?.id, body]);

  async function handleFavorite() {
    if (favoriteBusy) return;
    setFavoriteBusy(true);
    try {
      await toggleIthomeFavorite(article.id);
    } finally {
      setFavoriteBusy(false);
    }
  }

  function openOriginal() {
    void markIthomeRead(article.id);
    if (typeof window !== "undefined" && window.api?.openUrl) {
      void window.api.openUrl(article.link);
    } else if (article.link) {
      window.open(article.link, "_blank", "noopener");
    }
  }

  const paragraphs = splitParagraphs(body);
  const readingTextReady = !bodyLoading && paragraphs.length > 0;
  const st = ttsState.value;
  const speakingThis = st.articleId === article?.id && st.status !== "idle";
  const active = speakingThis || st.status === "awaiting-next";

  // v3.7 连续阅读/切文章自动续读: TTS 处于活跃态且文章变了, 正文就绪后自动读下一篇
  useEffect(() => {
    if (!readingTextReady || !article?.id) return;
    const cur = ttsState.value;
    if (
      (cur.status === "awaiting-next" || cur.status === "speaking" || cur.status === "paused") &&
      cur.articleId !== article.id
    ) {
      speakArticle(article.id, article.title || "IT 新闻", paragraphs);
    }
  }, [article?.id, readingTextReady, article?.title, paragraphs]);

  // v3.7.1: 助手 read_ithome_aloud — 选中文章 + 正文就绪后自动开播, 播一次即清
  useEffect(() => {
    const req = ttsAutoplayRequest.value;
    if (!req || !readingTextReady || !article?.id || req.id !== article.id) return;
    ttsAutoplayRequest.value = null;
    speakArticle(article.id, article.title || "IT 新闻", paragraphs);
  }, [article?.id, readingTextReady, article?.title, paragraphs]);

  function handleTtsToggle() {
    const cur = ttsState.value;
    if (speakingThis && cur.status === "speaking") {
      pauseTts();
    } else if (speakingThis && cur.status === "paused") {
      resumeTts();
    } else {
      speakArticle(article.id, article.title || "IT 新闻", paragraphs);
    }
  }

  return (
    <article class="ithome-reader">
      <header class="ithome-reader-head">
        <div class="ithome-reader-kicker">{article.category || "IT 新闻"}</div>
        <h1>{article.title}</h1>
        <div class="ithome-reader-meta">
          <span>{article.source || "IT之家"}</span>
          <span>·</span>
          <span>{formatArticleTime(article.pubDate) || "时间未知"}</span>
          {body.length >= MIN_USEFUL_BODY_CHARS && <span class="ithome-reader-body-status">正文已加载</span>}
        </div>
        <div class="ithome-reader-actions">
          <button type="button" class="ithome-reader-action is-primary" onClick={() => void markIthomeRead(article.id)}>
            标记已读
          </button>
          <button type="button" class="ithome-reader-action" onClick={() => void handleFavorite()} disabled={favoriteBusy}>
            <PinIcon filled={favorited} size={14} /> {favorited ? "已收藏" : "收藏"}
          </button>
          <button type="button" class="ithome-reader-action" onClick={openOriginal}>
            <IconExternalLink size={14} /> 打开原文
          </button>
          <button
            type="button"
            class={`ithome-reader-action${active ? " is-speaking" : ""}`}
            onClick={handleTtsToggle}
            title="语音朗读本文 (连续阅读可在播放条开启)"
          >
            {speakingThis && st.status === "paused" ? "继续朗读" : speakingThis ? "暂停朗读" : "朗读"}
          </button>
        </div>
      </header>

      <div class="ithome-reader-body">
        {bodyLoading && (
          <div class="ithome-reader-loading">
            <IconRefresh size={14} /> 正在抓取正文…
          </div>
        )}
        {bodyError && (
          <div class="ithome-reader-error" role="alert">
            <span>{bodyError}</span>
            <button type="button" onClick={openOriginal}>打开原文</button>
          </div>
        )}
        {!bodyLoading && !bodyError && paragraphs.length === 0 && (
          <div class="ithome-reader-empty">暂无正文，建议打开原文查看。</div>
        )}
        {paragraphs.map((paragraph, index) => (
          <p key={`${article.id}-${index}`}>{paragraph}</p>
        ))}
      </div>

      <NewsAnalysisPanel article={article} />
    </article>
  );
}

export default NewsReader;
