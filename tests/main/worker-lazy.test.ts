/**
 * tests/main/worker-lazy.test.ts
 *
 * 守住 worker 懒启动契约：启动阶段不 spawn；首次 enqueue 才 ensure；
 * cancel/stop 在未初始化时 noop。WorkerPool.start 的幂等性单独验证。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WorkerPool } from "../../src/workers/pool.ts";

const indexSource = readFileSync(
  join(__dirname, "..", "..", "src", "main", "index.ts"),
  "utf8",
);

describe("worker lazy startup contract", () => {
  it("bootstrap 不再 eager 初始化 pool", () => {
    expect(indexSource).not.toMatch(/const poolOut = initWorkerPool\(\)/);
    expect(indexSource).not.toMatch(/timings\.pool = poolOut\.ms/);
    expect(indexSource).toMatch(
      /function ensurePool\(\): any \{[\s\S]*?if \(pool\) return pool;/,
    );
    expect(indexSource.match(/pool: poolFacade/g)).toHaveLength(2);
  });

  it("facade 首次 enqueue 才初始化，cancel/stop 未初始化时 noop", () => {
    const start = indexSource.indexOf("const poolFacade");
    const facade = indexSource.slice(start, indexSource.indexOf("let trayMgr"));

    expect(facade).toMatch(/ensurePool\(\)\.enqueue\(task\)/);
    expect(facade).toMatch(/!pool \|\| typeof pool\.cancelJob/);
    expect(facade).toMatch(/stop\(\) \{[\s\S]*?if \(!pool\) return;/);
  });

  it("初始化失败记录日志并向 enqueue 返回 rejected promise", () => {
    expect(indexSource).toMatch(
      /mainLog\.error\(`worker pool init failed: \$\{errMsg\(err\)\}`\)/,
    );
    expect(indexSource).toMatch(/return Promise\.reject\(err\)/);
  });

  it("保留 detect-worker 路径字面量与 BENCH 行为", () => {
    expect(indexSource).toContain('"detect-worker.js"');
    expect(indexSource).toContain('process.env.BENCH === "1"');
  });

  it("WorkerPool.start 幂等，start 前不 spawn", async () => {
    const pool = new WorkerPool({ size: 2 });
    try {
      expect(pool.workers).toEqual([null, null]);
      pool.start();
      const first = [...pool.workers];
      expect(first.every((slot: any) => slot !== null)).toBe(true);

      pool.start();
      expect(pool.workers[0]).toBe(first[0]);
      expect(pool.workers[1]).toBe(first[1]);
    } finally {
      await pool.stop();
    }
  });
});
