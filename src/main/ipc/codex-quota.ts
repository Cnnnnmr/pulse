import { spawn } from "node:child_process";
import { accessSync, constants, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { CodexQuotaWindow } from "../../shared/ipc-contracts";

export function readCodexQuotaWindows(payload: unknown): CodexQuotaWindow[] {
  const response = payload as {
    rateLimitsByLimitId?: { codex?: unknown };
    rateLimits?: { limitId?: unknown };
  } | null;
  const bucket = (response?.rateLimitsByLimitId?.codex ??
    (response?.rateLimits?.limitId == null || response.rateLimits.limitId === "codex"
      ? response?.rateLimits : null)) as { primary?: unknown; secondary?: unknown; individualLimit?: unknown } | null;
  return [bucket?.primary, bucket?.secondary, bucket?.individualLimit].flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const { usedPercent, remainingPercent, windowDurationMins, resetsAt, limit, used } = entry as Record<string, unknown>;
    const remaining = index === 2 ? remainingPercent : typeof usedPercent === "number" ? 100 - usedPercent : null;
    return [{
      ...(index === 2 ? {
        kind: "individual" as const,
        limitAmount: typeof limit === "string" ? limit.trim() || undefined : undefined,
        usedAmount: typeof used === "string" ? used.trim() || undefined : undefined,
      } : {}),
      remainingPercent: typeof remaining === "number" && Number.isFinite(remaining)
        ? Math.max(0, Math.min(100, remaining)) : null,
      durationMins: typeof windowDurationMins === "number" && Number.isFinite(windowDurationMins) && windowDurationMins > 0
        ? windowDurationMins : null,
      resetsAt: typeof resetsAt === "number" && Number.isFinite(resetsAt) && resetsAt > 0 && resetsAt <= 8.64e12
        ? resetsAt * 1000 : null,
    }];
  });
}

export async function queryCodexQuota(accessToken: string, accountId: string): Promise<CodexQuotaWindow[]> {
  const executable = ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", "/usr/bin/codex",
    join(homedir(), ".local/bin/codex")].find((path) => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (!executable) return [];
  const directory = mkdtempSync(join(tmpdir(), "pulse-codex-quota-"));
  try {
    return await new Promise<CodexQuotaWindow[]>((resolve) => {
      const child = spawn(executable, ["app-server", "--stdio"], {
        cwd: directory,
        env: {
          PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
          CODEX_HOME: directory,
          HOME: directory,
          TMPDIR: directory,
        },
        stdio: ["pipe", "pipe", "ignore"],
      });
      const lines = createInterface({ input: child.stdout });
      let phase = 1;
      let result: CodexQuotaWindow[] = [];
      const timer = setTimeout(() => child.kill("SIGKILL"), 12_000);
      child.on("error", () => { result = []; });
      child.stdin.on("error", () => child.kill("SIGKILL"));
      child.on("close", () => {
        clearTimeout(timer);
        lines.close();
        resolve(result);
      });

      const send = (method: string, id?: number, params?: Record<string, unknown>) => {
        child.stdin.write(JSON.stringify({ method, id, params }) + "\n");
      };
      lines.on("line", (line) => {
        try {
          const message = JSON.parse(line);
          if (message.method && message.id != null) {
            child.kill("SIGKILL");
            return;
          }
          if (message.id !== phase) return;
          if (message.error || message.result == null) {
            child.kill("SIGKILL");
            return;
          }
          phase++;
          if (message.id === 1) {
            send("initialized");
            send("account/login/start", 2, {
              type: "chatgptAuthTokens", accessToken, chatgptAccountId: accountId,
            });
          } else if (message.id === 2) {
            send("account/rateLimits/read", 3);
          } else {
            result = message.result.accountId && message.result.accountId !== accountId
              ? [] : readCodexQuotaWindows(message.result);
            child.stdin.end();
            child.kill();
          }
        } catch {
          child.kill("SIGKILL");
        }
      });
      send("initialize", 1, {
        clientInfo: { name: "pulse", version: "1.0.0" },
        capabilities: { experimentalApi: true },
      });
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
