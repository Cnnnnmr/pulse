/**
 * perf bench 专用 vitest 配置 — tests/perf/** 是时延敏感测试,
 * 并发全量跑会被负载抖动误判 (实测 25ms 单跑 / 157ms 全量超 100ms 阈值),
 * 从默认套件 (vitest.config.js exclude) 拆出, 用 `npm run test:perf` 独占跑.
 */
const base = require("./vitest.config.js");

module.exports = {
  ...base,
  test: {
    ...base.test,
    include: ["tests/perf/**/*.test.{js,jsx,ts,tsx}", "tests/perf/**/*.bench.{js,jsx,ts,tsx}"],
    exclude: [],
  },
};
