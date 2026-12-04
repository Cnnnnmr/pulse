import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readdirSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { dialog } from "electron";
import type { IpcMainInvokeEvent } from "electron";
import type { CodexAccount, CodexAccountAction, CodexAccountQuota, CodexAccountResult } from "../../shared/ipc-contracts";
import type { createIpcContext } from "./context";
import { queryCodexQuota } from "./codex-quota";

const store = join(homedir(), ".codex-accounts");
const currentPath = join(homedir(), ".codex", "auth.json");
const maxSize = 128 * 1024;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function claims(token: unknown) {
  if (typeof token !== "string") return {};
  const parts = token.split(".");
  if (parts.length !== 3) return {};
  try {
    return object(JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")));
  } catch {
    return {};
  }
}

function date(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function readCredential(path: string, importing = false) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxSize) throw new Error("凭证必须是小于 128 KB 的普通文件");
    let raw = readFileSync(fd);
    let data: Record<string, unknown> = {};
    try {
      const source = raw.toString("utf8");
      const normalized = importing
        ? source.replace(/^\uFEFF/, "").replace(/^[ \t\u00a0]+/gm, (indent) => indent.replace(/\u00a0/g, " "))
        : source;
      data = object(JSON.parse(normalized));
      if (source !== normalized) raw = Buffer.from(normalized, "utf8");
    } catch {
      if (importing) throw new Error("文件不是有效的 JSON，请重新导出原始 auth.json");
    }
    const tokens = object(data.tokens);
    const identity = claims(tokens.id_token);
    const access = claims(tokens.access_token);
    const identityAuth = object(identity["https://api.openai.com/auth"]);
    const accessAuth = object(access["https://api.openai.com/auth"]);
    const email = identity.email ?? object(access["https://api.openai.com/profile"]).email ?? access.email;
    const plan = identityAuth.chatgpt_plan_type ?? accessAuth.chatgpt_plan_type;
    const expires = typeof access.exp === "number" ? access.exp * 1000 : NaN;
    const accountId = accessAuth.chatgpt_account_id ?? tokens.account_id;
    const account: CodexAccount = {
      name: basename(path, ".json"),
      email: typeof email === "string" && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null,
      accountId: typeof accountId === "string" && accountId ? accountId : null,
      plan: typeof plan === "string" ? plan : null,
      refreshedAt: date(data.last_refresh),
      expiresAt: Number.isFinite(expires) && Math.abs(expires) <= 8.64e15 ? expires : null,
      subscriptionUntil: date(identityAuth.chatgpt_subscription_active_until ?? accessAuth.chatgpt_subscription_active_until),
      active: false,
    };
    const valid = !!account.email && [tokens.id_token, tokens.access_token, tokens.refresh_token]
      .every((token) => typeof token === "string" && token.length > 0);
    return { account, raw, path, valid, accountId, accessToken: tokens.access_token };
  } finally {
    closeSync(fd);
  }
}

type Credential = ReturnType<typeof readCredential>;
const emailKey = (entry: Credential) => entry.account.email?.toLowerCase();
const refresh = (entry: Credential) => entry.account.refreshedAt ?? -Infinity;
const quotaKey = (entry: Credential) => createHash("sha256").update(entry.raw).digest("hex");
const quotaSource = (entry: Credential, current: Credential | null) =>
  current?.valid && isCurrent(entry, current) && refresh(current) >= refresh(entry) ? current : entry;

function readOptional(path: string): Credential | null {
  try {
    return readCredential(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

function library() {
  mkdirSync(store, { mode: 0o700, recursive: true });
  if (!lstatSync(store).isDirectory()) throw new Error("账号库必须是普通目录");
  return readdirSync(store, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && entry.name.endsWith(".json"))
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const credential = readOptional(join(store, entry.name));
      return credential ? [credential] : [];
    });
}

function visibleEntries(entries: Credential[]) {
  const unique = new Map<string, Credential>();
  for (const entry of entries) {
    const key = emailKey(entry) || entry.path;
    const existing = unique.get(key);
    if (!existing || Number(entry.valid) > Number(existing.valid)
      || (entry.valid === existing.valid && refresh(entry) > refresh(existing))) unique.set(key, entry);
  }
  return [...unique.values()];
}

function buildReport(quota: Map<string, CodexAccountQuota>, message?: string): CodexAccountResult {
  const current = readOptional(currentPath);
  const accounts = visibleEntries(library()).map((entry) => ({
    ...entry.account, active: isCurrent(entry, current), quota: quota.get(quotaKey(quotaSource(entry, current))),
  }));
  return { ok: true, accounts, current: current ? { ...current.account, active: true } : null, message };
}

function isCurrent(entry: Credential, current: Credential | null) {
  return !!current && (entry.raw.equals(current.raw)
    || (!!emailKey(entry) && emailKey(entry) === emailKey(current)));
}

function writePrivate(path: string, raw: Buffer) {
  const temporary = mkdtempSync(join(dirname(path), ".pulse-codex-"));
  try {
    const file = join(temporary, "auth.json");
    writeFileSync(file, raw, { mode: 0o600, flag: "wx" });
    renameSync(file, path);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function storeCredential(incoming: Credential, entries: Credential[]) {
  const existing = visibleEntries(entries).find((entry) => emailKey(entry) === emailKey(incoming));
  if (existing?.valid && refresh(existing) >= refresh(incoming)) return false;
  const stem = emailKey(incoming)?.split("@")[0]
    .replace(/[^a-z0-9._-]+/g, "-").replace(/^\.+/, "").slice(0, 60) || "account";
  const used = new Set(readdirSync(store).map((name) => name.toLowerCase()));
  let file = stem + ".json";
  for (let suffix = 2; used.has(file); suffix++) file = `${stem}-${suffix}.json`;
  writePrivate(existing?.path ?? join(store, file), incoming.raw);
  return true;
}

function assertCodexStopped() {
  if (process.platform !== "darwin") throw new Error("此平台暂不支持切换 Codex 凭证");
  const processes = execFileSync("/bin/ps", ["-axo", "comm="], { encoding: "utf8", timeout: 3000 });
  if (processes.split("\n").some((line) =>
    /(?:^|\/)(?:codex|CodexCLI|[Cc]odex-agent)\s*$|\/(?:ChatGPT|Codex)\.app\/Contents\/MacOS\//.test(line.trim()),
  )) throw new Error("请退出 ChatGPT、Codex 和使用 Codex 的编辑器会话，再切换账号");
}

export function registerCodexAccountHandlers(ctx: ReturnType<typeof createIpcContext>) {
  let busy = false;
  let quota = new Map<string, CodexAccountQuota>();
  let quotaRefresh: Promise<CodexAccountResult> | undefined;
  const report = (message?: string) => buildReport(quota, message);

  async function refreshQuota() {
    const current = readOptional(currentPath);
    const sources = visibleEntries(library()).map((entry) => quotaSource(entry, current));
    const updated = new Map<string, CodexAccountQuota>();
    for (let index = 0; index < sources.length; index += 3) {
      await Promise.all(sources.slice(index, index + 3).map(async (entry) => {
        if (!entry.valid || typeof entry.accessToken !== "string" ||
            typeof entry.accountId !== "string" || !entry.accountId ||
            (entry.account.expiresAt !== null && entry.account.expiresAt <= Date.now())) return;
        const windows = await queryCodexQuota(entry.accessToken, entry.accountId).catch(() => []);
        updated.set(quotaKey(entry), { checkedAt: Date.now(), windows });
      }));
    }
    quota = updated;
    return report();
  }

  ctx.safeHandle("codex-accounts:manage", async (event, input): Promise<CodexAccountResult> => {
    const window = ctx.getWindow?.();
    const invoke = event as IpcMainInvokeEvent;
    if (!window || invoke.sender !== window.webContents || invoke.senderFrame !== window.webContents.mainFrame) {
      return { ok: false, error: "此窗口无法管理 Codex 账号" };
    }
    let ownsMutation = false;
    try {
      const action = input as CodexAccountAction;
      if (action?.kind === "list") return report();
      if (busy) return { ok: false, error: "请等待当前操作完成" };
      if (action?.kind === "refresh-quota") {
        quotaRefresh ??= refreshQuota().finally(() => { quotaRefresh = undefined; });
        return await quotaRefresh;
      }
      if (quotaRefresh) return { ok: false, error: "请等待额度查询完成" };
      busy = true;
      ownsMutation = true;
      if (action?.kind === "import") {
        const { canceled, filePaths } = await dialog.showOpenDialog(window, {
          title: "导入 Codex 凭证", properties: ["openFile"], filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (canceled || !filePaths[0]) return report();
        const incoming = readCredential(filePaths[0], true);
        if (!incoming.account.email) throw new Error("无法从凭证中识别账号邮箱");
        if (!incoming.valid) throw new Error("缺少完整的 Codex 登录凭证，请重新导出 auth.json");
        const current = readOptional(currentPath);
        if (current?.valid && isCurrent(incoming, current) && refresh(current) > refresh(incoming)) {
          storeCredential(current, library());
          return report("已保留刷新时间较新的凭证");
        }
        const saved = storeCredential(incoming, library());
        return report(saved ? "已导入凭证" : "已保留库中刷新时间相同或更新的凭证");
      }
      if (action?.kind !== "export" && action?.kind !== "switch" && action?.kind !== "delete") {
        throw new Error("不支持的账号操作");
      }
      const entries = library();
      const current = readOptional(currentPath);
      const target = action.kind === "export" && action.name === undefined
        ? current : visibleEntries(entries).find((entry) => entry.account.name === action.name);
      if (!target) throw new Error("找不到这份凭证，请刷新列表");
      if (action.kind === "export") {
        const label = target.account.email?.split("@")[0].replace(/[^a-zA-Z0-9._-]/g, "_");
        const { canceled, filePath } = await dialog.showSaveDialog(window, {
          title: "导出 Codex 凭证", defaultPath: `${label || "codex"}-auth.json`,
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (canceled || !filePath) return report();
        const parent = realpathSync(dirname(filePath));
        if ([store, dirname(currentPath)].some((path) => {
          const internal = existsSync(path) ? realpathSync(path) : path;
          return parent === internal || parent.startsWith(internal + "/");
        })) throw new Error("请选择账号库和 Codex 配置目录以外的位置");
        writePrivate(join(parent, basename(filePath)), target.raw);
        return report("已导出凭证");
      }
      if (action.kind === "delete") {
        if (isCurrent(target, current)) throw new Error("正在使用的账号不能删除");
        for (const entry of entries) {
          if (entry === target || (emailKey(target) && emailKey(entry) === emailKey(target))) unlinkSync(entry.path);
        }
        return report("已删除账号");
      }
      if (!target.valid) throw new Error("这份文件不是可识别的 Codex 登录凭证");
      const now = Date.now();
      const { expiresAt, subscriptionUntil } = target.account;
      if (expiresAt !== null && expiresAt <= now) throw new Error("凭证已过期，请导入新凭证后再切换");
      if (subscriptionUntil !== null && subscriptionUntil <= now) throw new Error("订阅已到期，无法切换到此账号");
      if (isCurrent(target, current)) return report("当前已使用该账号");
      assertCodexStopped();
      if (current && !current.valid) throw new Error("当前凭证无法安全备份，请先用 Codex 登录");
      if (current) storeCredential(current, entries);
      mkdirSync(dirname(currentPath), { mode: 0o700, recursive: true });
      writePrivate(currentPath, target.raw);
      return report("已切换账号，请重新打开 Codex");
    } catch (error) {
      const message = error instanceof Error && !("code" in error) ? error.message : "无法访问凭证文件或检查 Codex 进程";
      return { ok: false, error: message };
    } finally {
      if (ownsMutation) busy = false;
    }
  }, { log: false });
}
