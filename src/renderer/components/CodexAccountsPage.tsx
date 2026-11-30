import { useEffect, useState } from "preact/hooks";
import type { CodexAccount, CodexAccountAction, CodexAccountResult } from "../../shared/ipc-contracts";
import { openConfirm } from "../store/confirmStore.ts";
import { IconArrowUp, IconClock, IconRefresh, IconUsers } from "./icons.tsx";
import "./CodexAccountsPage.css";

const dateTime = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "short", timeStyle: "medium", hour12: false,
});
const formatTime = (timestamp: number | null) => timestamp === null ? "—" : dateTime.format(timestamp);
const quotaAmount = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function formatQuotaAmount(value: string | undefined) {
  if (!value) return "未提供";
  const match = /^([$€£¥]?)([+-]?\d+(?:\.\d+)?)(\s+\S.*)?$/.exec(value);
  if (!match || !Number.isFinite(Number(match[2]))) return value;
  return `${match[1]}${quotaAmount.format(Number(match[2]))}${match[3] ?? ""}`;
}

function quotaDuration(minutes: number | null, index: number) {
  if (minutes === null) return index === 0 ? "主要窗口" : "次要窗口";
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`;
  return minutes % 60 === 0 ? `${minutes / 60} 小时` : `${minutes} 分钟`;
}

function status(account: CodexAccount) {
  if (!account.email) return { label: "无法识别", tone: "unknown" };
  if (account.expiresAt !== null && account.expiresAt <= Date.now()) return { label: "凭证已过期", tone: "expired" };
  if (account.subscriptionUntil !== null && account.subscriptionUntil <= Date.now()) return { label: "订阅已到期", tone: "expired" };
  if (account.expiresAt === null) return { label: "到期时间未知", tone: "unknown" };
  if (account.expiresAt - Date.now() < 86_400_000) return { label: "即将到期", tone: "soon" };
  return { label: "未过期", tone: "valid" };
}

export function CodexAccountsPage() {
  const [snapshot, setSnapshot] = useState<Extract<CodexAccountResult, { ok: true }> | null>(null);
  const [busy, setBusy] = useState(true);
  const [checkingQuota, setCheckingQuota] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(...actions: CodexAccountAction[]) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      for (const action of actions) {
        setCheckingQuota(action.kind === "refresh-quota");
        const result = await window.api.codexAccounts(action);
        if (!result.ok) {
          setError(result.error);
          break;
        }
        setSnapshot(result);
        setMessage(result.message || "");
        if (action.kind === "list" && !result.accounts.length) break;
      }
    } catch {
      setError("无法连接 Codex 账号管理，请重新打开 Pulse");
    } finally {
      setBusy(false);
      setCheckingQuota(false);
    }
  }

  useEffect(() => { void run({ kind: "list" }, { kind: "refresh-quota" }); }, []);

  async function remove(account: CodexAccount) {
    const confirmed = await openConfirm({
      title: "删除 Codex 账号",
      message: `删除账号库中 ${account.email ?? account.name} 的凭证？`,
      confirmText: "删除",
    });
    if (confirmed) await run({ kind: "delete", name: account.name });
  }

  const current = snapshot?.current;
  const rows = (snapshot?.accounts ?? []).map((account) => ({ account, state: status(account) }));
  const expired = rows.filter(({ state }) => state.tone === "expired").length;
  const currentState = current ? status(current) : null;

  return (
    <div class="codex-accounts-page">
      <header class="codex-accounts-heading">
        <div>
          <h2>Codex 账号</h2>
          <p>管理本机登录凭证</p>
        </div>
        <button type="button" class="btn codex-import" disabled={busy}
          onClick={() => void run({ kind: "import" })}><span aria-hidden="true"><IconArrowUp /></span>导入凭证</button>
      </header>

      <div class="codex-accounts-overview">
        <section class="codex-current" aria-labelledby="codex-current-title">
          <div class="codex-current-top">
            <div class="codex-current-icon" aria-hidden="true"><IconUsers size={22} /></div>
            <div>
              <h3 id="codex-current-title">当前账号</h3>
              <p>{current?.email ?? (snapshot ? "暂无可识别账号" : "正在读取…")}</p>
            </div>
            {currentState && <span class="codex-status" data-tone={currentState.tone}>{currentState.label}</span>}
          </div>
          <div class="codex-current-bottom">
            <div class="codex-current-expiry">
              <span aria-hidden="true"><IconClock /></span>
              <span>凭证到期 <strong>{formatTime(current?.expiresAt ?? null)}</strong></span>
            </div>
            <button type="button" class="btn codex-current-export" disabled={busy || !current}
              onClick={() => void run({ kind: "export" })}>导出当前凭证</button>
          </div>
        </section>
        <dl class="codex-library-summary" aria-label="账号库概况">
          <div><dt>库中账号</dt><dd>{snapshot ? rows.length : "—"}</dd></div>
          <div><dt>已过期</dt><dd class={expired ? "codex-expired-total" : ""}>{snapshot ? expired : "—"}</dd></div>
        </dl>
      </div>

      <section class="codex-library" aria-labelledby="codex-library-title">
        <header class="codex-library-heading">
          <h3 id="codex-library-title">账号库</h3>
          <button type="button" class="btn btn-ghost btn-sm codex-refresh" disabled={busy || !rows.length}
            onClick={() => void run({ kind: "refresh-quota" })}>
            <span aria-hidden="true"><IconRefresh size={14} /></span>{checkingQuota ? "查询中…" : "刷新额度"}
          </button>
        </header>
        {error && <p class="codex-account-feedback" role="alert">{error}</p>}
        {message && <p class="codex-account-feedback" role="status">{message}</p>}
        {rows.length ? (
          <div class="codex-account-table" role="region" aria-label="Codex 账号库" tabIndex={0}>
            <table>
              <thead><tr>
                <th scope="col">账号</th><th scope="col">最近刷新</th><th scope="col">凭证到期</th>
                <th scope="col">状态</th><th scope="col">Codex 额度</th><th scope="col">操作</th>
              </tr></thead>
              <tbody>{rows.map(({ account, state }) => (
                <tr key={account.name} class={account.active ? "codex-row-active" : undefined}>
                  <th scope="row">
                    <div class="codex-identity">
                      <span class="codex-avatar" aria-hidden="true">{(account.email ?? account.name).slice(0, 1).toUpperCase()}</span>
                      <div>
                        <div class="codex-email">{account.email ?? account.name}</div>
                        <div class="codex-meta">
                          {account.plan ?? "套餐未知"}
                          {account.subscriptionUntil !== null && ` · 订阅至 ${dateTime.format(account.subscriptionUntil).split(" ")[0]}`}
                        </div>
                      </div>
                    </div>
                  </th>
                  <td class="codex-row-refresh"><span aria-hidden="true" class="codex-compact-label">最近刷新</span>{formatTime(account.refreshedAt)}</td>
                  <td class="codex-row-expiry"><span aria-hidden="true" class="codex-compact-label">凭证到期</span>{formatTime(account.expiresAt)}</td>
                  <td><span class="codex-status" data-tone={state.tone}>{state.label}</span>
                    {account.active && <span class="codex-in-use">使用中</span>}</td>
                  <td class="codex-row-quota">
                    <span aria-hidden="true" class="codex-compact-label">Codex 额度</span>
                    {account.quota?.windows.length ? account.quota.windows.map((window, index) => (
                      <div key={index} class="codex-quota-window">
                        <strong>{window.kind === "individual" ? "个人额度" : quotaDuration(window.durationMins, index)} · 剩余 {window.remainingPercent === null ? "未提供" : `${window.remainingPercent}%`}</strong>
                        <div class="codex-meta">已用 {formatQuotaAmount(window.usedAmount)} · 上限 {formatQuotaAmount(window.limitAmount)}</div>
                        <div>重置 {window.resetsAt === null ? "未提供" : formatTime(window.resetsAt)}</div>
                      </div>
                    )) : <div>剩余 未提供 · 重置 未提供</div>}
                    <div class="codex-meta">最后查询 {account.quota ? formatTime(account.quota.checkedAt) : "未提供"}</div>
                  </td>
                  <td><div class="codex-account-actions">
                    <button type="button" class="btn btn-ghost btn-sm" disabled={busy}
                      onClick={() => void run({ kind: "export", name: account.name })}>导出</button>
                    <button type="button" class="btn btn-ghost btn-sm codex-switch"
                      disabled={busy || account.active || !account.email || state.tone === "expired"}
                      onClick={() => void run({ kind: "switch", name: account.name })}>切换</button>
                    <button type="button" class="btn btn-ghost btn-sm codex-delete" disabled={busy || account.active}
                      onClick={() => void remove(account)}>删除</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : !error && <p class="codex-empty">{snapshot ? "暂无账号，导入 auth.json 即可添加。" : "正在读取账号库…"}</p>}
      </section>
      <p class="codex-footnote">刷新额度会在线查询账号库。导出文件包含登录凭证，切换账号前请退出 Codex。</p>
    </div>
  );
}
