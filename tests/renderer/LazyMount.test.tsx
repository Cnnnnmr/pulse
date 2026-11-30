// @vitest-environment happy-dom
/**
 * LazyMount — 浮层按需加载容器.
 *
 * 覆盖:
 *   - 首次 open 前不调用 loader, 不渲染
 *   - 首次 open 显示 aria-busy fallback, 成功后渲染真实组件
 *   - 加载成功后关闭 signal 仍保持挂载 (本地 state 不丢)
 *   - 加载失败 fallback 消失, 下次重开重试
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentType } from "preact";
import { cleanup, render, waitFor } from "@testing-library/preact";
import { signal } from "@preact/signals";
import { LazyMount } from "../../src/renderer/components/LazyMount.tsx";

function Loaded() {
  return <div data-testid="loaded">loaded</div>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("LazyMount", () => {
  beforeEach(() => {
    cleanup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not load before first open", () => {
    const open = signal(false);
    const load = vi.fn(() => Promise.resolve(Loaded as ComponentType));
    const { container } = render(<LazyMount signal={open} load={load} />);

    expect(load).not.toHaveBeenCalled();
    expect(container.firstChild).toBeNull();
  });

  it("shows aria-busy fallback on first open, then renders loaded component", async () => {
    const open = signal(false);
    const d = deferred<ComponentType>();
    const load = vi.fn(() => d.promise);
    const { container } = render(<LazyMount signal={open} load={load} />);

    open.value = true;
    await waitFor(() => {
      expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
      expect(load).toHaveBeenCalledTimes(1);
    });

    d.resolve(Loaded as ComponentType);
    await waitFor(() => {
      expect(container.querySelector('[data-testid="loaded"]')).toBeTruthy();
    });
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("stays mounted after the signal closes", async () => {
    const open = signal(false);
    const load = vi.fn(() => Promise.resolve(Loaded as ComponentType));
    const { container } = render(<LazyMount signal={open} load={load} />);

    open.value = true;
    await waitFor(() => {
      expect(container.querySelector('[data-testid="loaded"]')).toBeTruthy();
    });

    open.value = false;
    await waitFor(() => {
      expect(container.querySelector('[data-testid="loaded"]')).toBeTruthy();
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("hides fallback on load failure and retries on next open", async () => {
    const open = signal(false);
    const d1 = deferred<ComponentType>();
    const load = vi
      .fn<() => Promise<ComponentType>>()
      .mockImplementationOnce(() => d1.promise)
      .mockImplementationOnce(() => Promise.resolve(Loaded as ComponentType));
    const { container } = render(<LazyMount signal={open} load={load} />);

    open.value = true;
    await waitFor(() => {
      expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
      expect(load).toHaveBeenCalledTimes(1);
    });

    d1.reject(new Error("chunk missing"));
    await waitFor(() => {
      expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    });
    open.value = false;
    await waitFor(() => expect(container.firstChild).toBeNull());
    open.value = true;
    await waitFor(() => {
      expect(container.querySelector('[data-testid="loaded"]')).toBeTruthy();
    });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
