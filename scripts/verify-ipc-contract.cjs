/**
 * scripts/verify-ipc-contract.cjs
 *
 * IPC 契约静态校验 — 三端一致性检查（无依赖，正则提取）。
 *
 * 契约链路:
 *   声明层   src/shared/ipc-contracts.ts   IpcChannelMap["channel"] = { args, result }
 *   preload  preload.ts / preload-tray-ql.ts
 *            invokeChannel("ch") / subscribe("ch") / subscribeVoid("ch") / ipcRenderer.invoke/on/send
 *   main     src/main/**                   safeHandle("ch") / ipcMain.handle/on("ch") / sendToRenderer("ch") / .send("ch")
 *
 * 检查项:
 *   E1 error  preload 使用了 IpcChannelMap 未声明的通道（绕过类型边界）
 *   E2 error  已声明通道在 main 无任何 handler → 运行时 invoke 直接抛 "No handler registered"
 *   W1 warn   已声明通道 preload 从未引用（死契约条目或仅 tray/webview 用）
 *   W2 warn   main send 的通道无任何 preload 订阅 → 事件发出但没人收
 *   W3 warn   main handler 注册的通道 preload 从未 invoke（死 handler）
 *
 * 用法: node scripts/verify-ipc-contract.cjs   (exit 1 当存在 error 级问题)
 * 仅字面量通道名参与校验；模板字符串/变量名通道自动跳过（无法静态判定）。
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

// ── 文件收集 ────────────────────────────────────────────────────────

function walk(dir, exts, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === "dist-test" ||
        e.name === "renderer-dist" || e.name.startsWith(".")) continue;
    const fp = path.join(dir, e.name);
    if (e.isDirectory()) walk(fp, exts, out);
    else if (exts.some((x) => e.name.endsWith(x))) out.push(fp);
  }
  return out;
}

function read(rel) {
  try {
    return fs.readFileSync(path.join(ROOT, rel), "utf8");
  } catch {
    return "";
  }
}

// ── 提取器 ──────────────────────────────────────────────────────────

/** 声明层: IpcChannelMap 块内的 "channel": { 键 */
function extractDeclared() {
  const src = read("src/shared/ipc-contracts.ts");
  const m = src.match(/export interface IpcChannelMap\s*\{([\s\S]*?)\n\}/);
  if (!m) return { channels: new Map(), ok: false };
  const channels = new Map();
  const re = /["']([a-zA-Z0-9:_-]+)["']\s*:\s*\{/g;
  let mm;
  while ((mm = re.exec(m[1]))) channels.set(mm[1], "ipc-contracts.ts");
  return { channels, ok: true };
}

/** 从一段源码提取字面量通道名，按调用形态分类 */
function extractLiterals(src, patterns) {
  const found = new Set();
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      if (m[1]) found.add(m[1]);
    }
  }
  return found;
}

const PRELOAD_PATTERNS_INVOKE = [
  /invokeChannel\(\s*["']([^"']+)["']/g,
  /ipcRenderer\.invoke\(\s*["']([^"']+)["']/g,
  /ipcRenderer\.send\(\s*["']([^"']+)["']/g,
  /ipcRenderer\.sendSync\(\s*["']([^"']+)["']/g,
];
const PRELOAD_PATTERNS_SUB = [
  /(?:subscribe|subscribeVoid)\(\s*["']([^"']+)["']/g,
  /ipcRenderer\.on\(\s*["']([^"']+)["']/g,
  /ipcRenderer\.once\(\s*["']([^"']+)["']/g,
];
const MAIN_HANDLE_PATTERNS = [
  /safeHandle\(\s*["']([^"']+)["']/g,
  // ipcMain.handle / ipcMainRef.handle（release-notes.ts 等用变量持有 ipcMain）
  /[A-Za-z_$][\w$]*\.handle\(\s*["']([^"']+)["']/g,
  /(?:ipcMain|ipcMainRef)\.on\(\s*["']([^"']+)["']/g,
  /(?:ipcMain|ipcMainRef)\.once\(\s*["']([^"']+)["']/g,
];
const MAIN_SEND_PATTERNS = [
  /sendToRenderer\(\s*["']([^"']+)["']/g,
  /\.send\(\s*["']([^"']+)["']/g,
];

// ── 主流程 ──────────────────────────────────────────────────────────

const declared = extractDeclared();
if (!declared.ok) {
  console.error("verify-ipc-contract: 无法解析 IpcChannelMap（src/shared/ipc-contracts.ts 结构变了?）");
  process.exit(2);
}

const preloadFiles = ["preload.ts", "preload-tray-ql.ts"];
const preloadInvoke = new Set();
const preloadSub = new Set();
for (const f of preloadFiles) {
  const src = read(f);
  for (const c of extractLiterals(src, PRELOAD_PATTERNS_INVOKE)) preloadInvoke.add(c);
  for (const c of extractLiterals(src, PRELOAD_PATTERNS_SUB)) preloadSub.add(c);
}

const mainHandle = new Set();
const mainSend = new Set();
const mainFiles = walk("src/main", [".ts", ".js"]);
for (const fp of mainFiles) {
  let src;
  try {
    src = fs.readFileSync(fp, "utf8");
  } catch {
    continue;
  }
  for (const c of extractLiterals(src, MAIN_HANDLE_PATTERNS)) mainHandle.add(c);
  for (const c of extractLiterals(src, MAIN_SEND_PATTERNS)) mainSend.add(c);
}

// tray-quicklook.js 等独立页面脚本也可能订阅 send 通道（经 trayQl preload）
const extraListenerFiles = ["tray-quicklook.js"];
const allSubscribed = new Set(preloadSub);
for (const f of extraListenerFiles) {
  for (const c of extractLiterals(read(f), PRELOAD_PATTERNS_SUB)) allSubscribed.add(c);
}

const preloadAll = new Set([...preloadInvoke, ...preloadSub]);

// ── 判定 ────────────────────────────────────────────────────────────

const errors = [];
const warns = [];

/**
 * 豁免清单 — 有意不接 preload 的 main handler，逐条写明原因。
 * 格式: { channel, reason }
 */
const HANDLE_EXEMPT = [
  { channel: "search:rebuild", reason: "诊断用：devtools 手动触发重建搜索索引（register-search.ts 注释）" },
];

/**
 * 推送型通道判定: main send + preload/renderer 订阅、无 invoke 无 handler
 * → main→renderer 单向推送，E2（缺 handler）不适用。
 */
function isPushOnly(ch) {
  return mainSend.has(ch) && allSubscribed.has(ch) && !preloadInvoke.has(ch);
}

// E1: preload 用了未声明通道
for (const ch of [...preloadInvoke].sort()) {
  if (!declared.channels.has(ch)) {
    errors.push(`E1 preload invoke 通道未在 IpcChannelMap 声明: "${ch}"`);
  }
}

// E2: 已声明但 main 无 handler（invoke 必炸）。推送型通道豁免。
for (const ch of [...declared.channels.keys()].sort()) {
  if (mainHandle.has(ch) || isPushOnly(ch)) continue;
  errors.push(`E2 已声明通道 "${ch}" 在 src/main 无 safeHandle/ipcMain.handle — invoke 会抛 No handler registered`);
}

// W1: 已声明但 preload 从不引用（死契约）
for (const ch of [...declared.channels.keys()].sort()) {
  if (!preloadAll.has(ch)) {
    warns.push(`W1 已声明通道 "${ch}" preload 从未引用（死契约条目?）`);
  }
}

// W2: main send 的通道没人订阅
for (const ch of [...mainSend].sort()) {
  if (!allSubscribed.has(ch) && !preloadInvoke.has(ch)) {
    warns.push(`W2 main send 通道 "${ch}" 无任何 preload/renderer 订阅 — 事件发出但无人接收`);
  }
}

// W3: main handler 但 preload 从不 invoke（死 handler，或仅被 renderer 直接 invoke?）
// renderer 只能走 preload bridge，preload 未引用 ≈ 永远无人调用
const exemptReasons = new Map(HANDLE_EXEMPT.map((x) => [x.channel, x.reason]));
for (const ch of [...mainHandle].sort()) {
  if (preloadAll.has(ch)) continue;
  if (exemptReasons.has(ch)) continue;
  warns.push(`W3 main handler "${ch}" preload 从未 invoke（死 handler?）`);
}

// ── 输出 ────────────────────────────────────────────────────────────

console.log(`IPC 契约校验 — 声明 ${declared.channels.size} | preload invoke ${preloadInvoke.size} / sub ${preloadSub.size} | main handler ${mainHandle.size} / send ${mainSend.size}`);

if (errors.length) {
  console.error(`\n✗ ${errors.length} 个 error:`);
  for (const e of errors) console.error("  " + e);
}
if (warns.length) {
  console.warn(`\n⚠ ${warns.length} 个 warning:`);
  for (const w of warns) console.warn("  " + w);
}
if (!errors.length && !warns.length) {
  console.log("✓ 三端契约完全一致");
}

process.exit(errors.length ? 1 : 0);
