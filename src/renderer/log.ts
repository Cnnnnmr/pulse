/**
 * src/renderer/log.js
 *
 * Renderer 日志入口 — 跟 src/ai-sessions/session-log.js 同一风格.
 *
 * 默认: 生产静默, 开发 (import.meta.env.DEV) 走 console.
 * 调用方: import { log } from '../log.ts'（或 store-utils 包装；相对路径按调用方位置）.
 */

const IS_DEV =
  typeof process !== "undefined" &&
  process.env &&
  process.env.NODE_ENV !== "production";

function noop() {}

type LogFn = (_msg: any, ..._rest: any[]) => void;
type LogBackend = { info: LogFn; warn: LogFn; error: LogFn };

function consoleBackend(prefix?: string): LogBackend {
  // ponytail: log 库的核心就是薄包装 (console as any)[level], 这里集中调用无法避免
  const fmt = (level: any) => (msg: any, ...rest: any[]) => {
    if (typeof console === "undefined" || !(console as any)[level]) return;
    const tag = prefix ? `${prefix} ` : "";
    if (rest.length > 0) (console as any)[level](`${tag}${msg}`, ...rest);
    else (console as any)[level](`${tag}${msg}`);
  };
  return { info: fmt("log"), warn: fmt("warn"), error: fmt("error") };
}

const SILENT = { info: noop, warn: noop, error: noop };

/**
 * @param {string} [prefix] e.g. "[store]"
 * @param {{ info?: Function, warn?: Function, error?: Function }} [backend]
 */
function makeLog(prefix?: string, backend?: LogBackend): LogBackend {
  const be = backend || (IS_DEV ? consoleBackend(prefix) : SILENT);
  return {
    info: (msg, ...rest) => be.info(msg, ...rest),
    warn: (msg, ...rest) => be.warn(msg, ...rest),
    error: (msg, ...rest) => be.error(msg, ...rest),
  };
}

const defaultLog = makeLog();

/**
 * @param {string} prefix
 * @param {{ info?: Function, warn?: Function, error?: Function }} [backend]
 */
function taggedLog(prefix: string, backend?: LogBackend): LogBackend {
  return makeLog(prefix, backend || (IS_DEV ? consoleBackend(prefix) : SILENT));
}

export { defaultLog as log, taggedLog };
