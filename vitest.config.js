/**
 * vitest 配置 — CommonJS 项目，跟现有 main.js / checker.js 保持一致。
 * detector / worker pool / integration 跑在 node 下；
 * renderer 组件测试用 happy-dom 隔离环境（在测试文件头部加
 * `// @vitest-environment happy-dom` 切换）。
 */
const path = require("path");
const { defineConfig } = require("vitest/config");

module.exports = defineConfig({
  test: {
    environment: "node", // 默认 node；renderer 组件测试显式切到 happy-dom
    include: ["tests/**/*.test.{js,jsx,ts,tsx}", "tests/**/*.bench.{js,jsx,ts,tsx}"],
    // perf bench (tests/perf/**) 是时延敏感测试 — 并发全量跑会被负载抖动误判
    // (实测 25ms 单跑 / 157ms 全量), 从默认套件拆出, 用 `npm run test:perf` 单独跑.
    exclude: ["tests/perf/**"],
    // 干净 checkout 兜底: dist/preload.js 不存在就同步构建一次, 覆盖
    // pnpm exec vitest --run (CI release job 入口, 不走 npm lifecycle)
    // 与 npm test 两种路径. 见 tests/_setup/build-preload.cjs.
    globalSetup: ["./tests/_setup/build-preload.cjs", "./tests/_setup/build-main-ts.cjs"],
    // vitest 4: mock react-virtuoso 透传组件 (happy-dom 无 viewport, 真虚拟滚动无意义)
    // + polyfill localStorage (happy-dom 20.x localStorage.clear 不是函数, renderer 测试 beforeEach 大量调用).
    setupFiles: ["./tests/_setup/mock-react-virtuoso.ts", "./tests/_setup/polyfill-localstorage.ts"],
    testTimeout: 30000, // 7a-6: aggregator 测试触发真实网络 fallback, 8s 不够; 多数 detector 仍 ≤8s
    pool: "forks", // macOS 稳；windows 也兼容
    globals: false, // 显式 import，避免 vitest 1.x 的隐式全局
    env: {
      // Phase B1: AI Sessions tests assume UTC for local-day arithmetic
      // (filterByLocalDay / _localDayStart). Default macOS / Linux tz
      // would make dayStart off by hours, breaking dateKey assumptions.
      TZ: "UTC",
    },
    server: {
      deps: {
        // Phase B2: 让 vite 把 react-virtuoso 强制走预 bundle, 这样 resolve.alias 才能
        // 把它内部的 react / react-dom / react/jsx-runtime 重写到 preact/compat.
        // 否则 CJS bundle 里的 require('react') 走 Node resolver, 拿到真 react,
        // 产出的 forwardRef / memo 元素带 React $$typeof, preact 不识别, 渲染成 [object Object].
        inline: ["react-virtuoso"],
      },
    },
    // vitest 4 + vite 8: preact/compat 内部 require preact/hooks, 如果不一起预 bundle,
    // 会被解析成两份 preact 实例 (compat 走 alias 拿一份, hooks 走原生 require 拿另一份),
    // hooks 找不到 currentComponent 报 __H undefined. optimizeDeps.include 把整个 preact
    // 系列强制走 vite 的 deps optimizer, 保证单一实例.
    optimizeDeps: {
      include: ["preact", "preact/hooks", "preact/compat", "react-virtuoso"],
    },
    // P1: coverage 度量 — 本地 `pnpm run test:coverage`；CI 默认不开（全量跑偏慢）。
    // 主进程单测走 dist-test/*.cjs（requireMain），故 include 同时收 src 与 dist-test，
    // 否则 v8 只看到「从未 require」的 src → 全 0%。renderer 测直接吃 src。
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "html", "lcov"],
      reportsDirectory: "./coverage",
      include: [
        "src/main/**/*.ts",
        "src/renderer/**/*.{ts,tsx}",
        "src/shared/**/*.ts",
        "src/ai/**/*.ts",
        "src/workers/**/*.ts",
        "dist-test/main/per-file/**/*.cjs",
      ],
      exclude: [
        "src/main/index.ts",
        "**/*.d.ts",
        "tests/**",
        "dist/**",
        "renderer-dist/**",
        "node_modules/**",
      ],
    },
  },
  esbuild: {
    jsx: "automatic",
    jsxImportSource: "preact",
  },
  resolve: {
    // Phase 7b: src/.js shim 删除后, 测试里 `require("../../src/foo")` 或 `require("../../src/foo.js")`
    // (node CJS 默认会找 .js 然后 .json) 需要 vitest 显式声明 .ts 优先, 让 vitest 把
    // src/foo.ts 当作 module 入口. esbuild 处理 .ts (vitest 内部用 esbuild 转译).
    extensions: [".ts", ".tsx", ".js", ".jsx", ".json", ".cjs", ".mjs"],
    alias: [
      // Phase v1: 允许 renderer 文件 import 主进程模块 (tray-menu-prefs.js 提供单一真相).
      // vitest 1.x 默认 fs.strict 阻止跨 src 目录, 这里放开.
      { find: /^@main\/(.*)$/, replacement: path.resolve(__dirname, "src/main") + "/$1" },
      // Phase B2: react-virtuoso 是 React 编写的库, 用 preact/compat 替身让其在 happy-dom 下渲染.
      // jsx-runtime 优先指向 preact/jsx-runtime (与 --jsx-import-source=preact 一致);
      // compat 是 React API 的兼容层, 提供 createElement / forwardRef / memo 等.
      { find: /^react\/jsx-runtime$/, replacement: path.resolve(__dirname, "node_modules/preact/jsx-runtime") },
      { find: /^react\/jsx-dev-runtime$/, replacement: path.resolve(__dirname, "node_modules/preact/jsx-runtime") },
      { find: /^react-dom$/, replacement: path.resolve(__dirname, "node_modules/preact/compat") },
      { find: /^react-dom\/client$/, replacement: path.resolve(__dirname, "node_modules/preact/compat/client") },
      { find: /^react$/, replacement: path.resolve(__dirname, "node_modules/preact/compat") },
    ],
  },
});
