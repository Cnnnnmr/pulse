/**
 * 结构化页面实体 — 供 prompt / 模型直接引用 id.
 * v3.5: movie 实体与 visibleMovies 已随电影模块移除.
 */
export type PageEntitySelection = {
  financeArticle?: { id: string; title?: string };
  ithomeArticle?: { id: string; title?: string };
};

export type PageContextEntities = {
  activeNav: string;
  route: string;
  newsSubTab?: string;
  selection: PageEntitySelection;
};

export function buildPageContextEntities(input: {
  activeNav: string;
  route: string;
  newsSubTab?: string;
  selection?: PageEntitySelection;
}): PageContextEntities {
  return {
    activeNav: input.activeNav,
    route: input.route,
    newsSubTab: input.newsSubTab,
    selection: input.selection || {},
  };
}

export function formatPageEntitiesForPrompt(entities: PageContextEntities): string {
  const json = JSON.stringify(entities);
  return [
    "pageEntities=" + json,
    "说明: 打开详情优先用 selection 内 id（financeArticle.id / ithomeArticle.id）；",
    "有 id 时 open_* / pulse_open 务必带 id。",
  ].join("\n");
}
