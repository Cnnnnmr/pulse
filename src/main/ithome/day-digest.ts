/**
 * src/main/ithome/day-digest.ts
 *
 * 「一天新闻汇总分析」(v3.7) — 把某一天的全部 IT 新闻交给共享 LLM,
 * 产出结构化日报: 今日总览 / 重点事件 / 趋势观察 / 值得跟踪。
 *
 * 与单篇 article-ai.ts 的差别:
 *  - 输入是当天全部文章的 标题+摘要(+已有 AI 摘要 abstract), 不是正文全文;
 *  - 结果按 dateKey 缓存在 ithome_news.dayDigests, 内容变化 (新文章/正文更新)
 *    时 contentHash 失效自动重算;
 *  - 走 shared-llm chatCompletion (共用 AI 设置 + 预算 + 熔断)。
 */
"use strict";

import * as crypto from "crypto";
import { chatCompletion } from "../../ai/shared-llm";
import { resolvePrompt } from "../../ai/prompt-registry";
import { sanitizeLlmOutput } from "../../ai/sanitize-llm-output";
import * as newsRepository from "./news-repository";
import { mainLog } from "../log";

/** 参与汇总的最大文章数 — 超出按 pubDate 取最新 (prompt 体积护栏) */
const MAX_ARTICLES_IN_PROMPT = 80;
/** 每条新闻标题行的 excerpt 截断 */
const EXCERPT_CLIP = 80;
/** AI 摘要 abstract 截断 */
const ABSTRACT_CLIP = 120;
/** prompt 内容总体积护栏 */
const PROMPT_CONTENT_LIMIT = 24000;

export function dayArticlesFor(dateKey: string, statePath?: string): any[] {
    const news = newsRepository.load(statePath);
    const items: any[] = [];
    for (const a of Object.values(news.articles || {})) {
        if (a && a.dateKey === dateKey) items.push(a);
    }
    // 附带已有 AI 摘要 abstract, 供 prompt 提升质量 (没有就跳过)
    const summaries = news.summaries || {};
    for (const a of items) {
        const s = summaries[a.id];
        if (s && typeof s.abstract === "string" && s.abstract.trim()) {
            a.abstract = s.abstract;
        }
    }
    items.sort((a, b) => {
        const ta = Date.parse(a.pubDate || "") || a.fetchedAt || 0;
        const tb = Date.parse(b.pubDate || "") || b.fetchedAt || 0;
        return tb - ta;
    });
    return items;
}

function clip(text: any, max: number): string {
    const s = String(text || "").trim();
    if (s.length <= max) return s;
    return `${s.slice(0, max)}…`;
}

function digestContentHash(dateKey: string, articles: any[]): string {
    const base = articles
        .map((a) => `${a.id}|${a.title || ""}|${clip(a.excerpt, 120)}`)
        .join("\n");
    return crypto
        .createHash("sha256")
        .update(`${dateKey}\n${articles.length}\n${base}`)
        .digest("hex")
        .slice(0, 16);
}

export function buildDayDigestMessages(dateKey: string, articles: any[]): any[] {
    const prompt = resolvePrompt("ithome_day_digest");
    const lines: string[] = [];
    let used = 0;
    for (let i = 0; i < articles.length && i < MAX_ARTICLES_IN_PROMPT; i++) {
        const a = articles[i];
        const time = clip((a.pubDate || "").slice(11, 16), 5);
        const parts = [`【${time || "--:--"}】${clip(a.title, 60)}`];
        const excerpt = clip(a.excerpt, EXCERPT_CLIP);
        if (excerpt) parts.push(excerpt);
        const abstract = clip(a.abstract, ABSTRACT_CLIP);
        if (abstract) parts.push(`AI摘要:${abstract}`);
        const line = `${i + 1}. ${parts.join(" · ")}`;
        if (used + line.length > PROMPT_CONTENT_LIMIT && lines.length > 0) break;
        used += line.length;
        lines.push(line);
    }
    const systemParts = [`${prompt.system}\n${prompt.rules}`];
    if (prompt.fewShot && prompt.fewShot.trim()) {
        systemParts.push(`\n【参考示例】\n${prompt.fewShot.trim()}`);
    }
    return [
        {
            role: "system",
            content: systemParts.join("\n"),
        },
        {
            role: "user",
            content: [
                `以下是 ${dateKey} 当天的 ${lines.length} 条 IT 新闻（时间 · 标题 · 摘要）。请按系统提示的格式输出当天日报。`,
                "",
                ...lines,
            ].join("\n"),
        },
    ];
}

export async function generateDayDigest(opts: any): Promise<any> {
    const dateKey = opts && typeof opts.dateKey === "string" ? opts.dateKey : "";
    if (!dateKey) return { ok: false, reason: "invalid_args" };

    const statePath = opts && opts.statePath;
    const articles = dayArticlesFor(dateKey, statePath);
    if (articles.length === 0) {
        return { ok: false, reason: "no_articles" };
    }

    const hash = digestContentHash(dateKey, articles);
    const news = newsRepository.load(statePath);
    const cached = news.dayDigests && news.dayDigests[dateKey];
    if (!opts.force && cached && cached.contentHash === hash && cached.text) {
        return {
            ok: true,
            dateKey,
            text: cached.text,
            articleCount: cached.articleCount ?? articles.length,
            generatedAt: cached.generatedAt,
            cached: true,
        };
    }

    const llm = await chatCompletion(buildDayDigestMessages(dateKey, articles));
    if (!llm.ok) {
        mainLog.warn("[ithome/day-digest] llm failed", {
            dateKey,
            reason: llm.reason,
        });
        return { ok: false, reason: llm.reason || "llm_failed", error: llm.error };
    }

    const cleanText = sanitizeLlmOutput(llm.text);
    const entry = {
        dateKey,
        text: cleanText,
        articleCount: articles.length,
        contentHash: hash,
        generatedAt: Date.now(),
        provider: "shared",
    };
    saveDayDigest(dateKey, entry, statePath);
    return {
        ok: true,
        dateKey,
        text: cleanText,
        articleCount: entry.articleCount,
        generatedAt: entry.generatedAt,
        cached: false,
    };
}

export function saveDayDigest(dateKey: string, entry: any, statePath?: string): any {
    if (!dateKey || !entry || typeof entry !== "object") {
        return { ok: false, reason: "invalid_args" };
    }
    const news = newsRepository.load(statePath);
    const dayDigests = { ...(news.dayDigests || {}), [dateKey]: entry };
    const next = { ...news, dayDigests, ts: Date.now() };
    newsRepository.save(next, statePath);
    return { ok: true };
}

export function getDayDigest(dateKey: string, statePath?: string): any {
    if (!dateKey) return null;
    const news = newsRepository.load(statePath);
    return (news.dayDigests && news.dayDigests[dateKey]) || null;
}

module.exports = {
    generateDayDigest,
    saveDayDigest,
    getDayDigest,
    dayArticlesFor,
    buildDayDigestMessages,
};
