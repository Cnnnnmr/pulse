/**
 * tests/main/ipc/register-vault.test.ts
 *
 * 密钥存储 IPC 契约：channel 注册齐全 + 参数校验 + 返回形状。
 * (v3.4: reveal/copy/export/import 通道已随密钥库面板移除, 仅剩 list/set/delete)
 * 业务逻辑（加密/Keychain）在 tests/main/vault/secret-vault.test.ts。
 *
 * 沿用 register-open-url 的 require.cache stub 模式。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { requireMain, mainArtifactPath } = require("../../_setup/require-main.cjs");

const listEntries = vi.fn();
const setEntry = vi.fn();
const deleteEntry = vi.fn();

const electronPath = require.resolve("electron");
const registerPath = mainArtifactPath("ipc/register-vault");
const secretVaultPath = mainArtifactPath("vault/secret-vault");

const EXPECTED_CHANNELS = ["vault:list", "vault:set", "vault:delete"];

function freshModule() {
  vi.resetModules();
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: { app: {}, dialog: {} },
  };
  require.cache[secretVaultPath] = {
    id: secretVaultPath,
    filename: secretVaultPath,
    loaded: true,
    exports: { listEntries, setEntry, deleteEntry },
  };
  return require(registerPath);
}

function collectHandlers() {
  const handlers: Record<string, (...args: any[]) => any> = {};
  const safeHandle = vi.fn((channel: string, fn: any) => {
    handlers[channel] = fn;
  });
  return { handlers, safeHandle };
}

describe("vault IPC contract", () => {
  let mod: any;

  beforeEach(() => {
    listEntries.mockReset();
    setEntry.mockReset();
    deleteEntry.mockReset();
    mod = freshModule();
  });

  afterEach(() => {
    for (const p of [electronPath, registerPath, secretVaultPath]) {
      delete require.cache[p];
    }
  });

  it("无 safeHandle 时不注册任何 channel", () => {
    expect(() => mod.registerVaultHandlers({})).not.toThrow();
  });

  it("注册全部 vault:* channel（v3.4 起 list/set/delete 三个）", () => {
    const { handlers, safeHandle } = collectHandlers();
    mod.registerVaultHandlers({ safeHandle });
    for (const ch of EXPECTED_CHANNELS) {
      expect(safeHandle, `missing ${ch}`).toHaveBeenCalledWith(ch, expect.any(Function));
      expect(handlers[ch]).toBeDefined();
    }
  });

  it("vault:list 透传 listEntries 结果", async () => {
    listEntries.mockResolvedValue({ ok: true, entries: [] });
    const { handlers, safeHandle } = collectHandlers();
    mod.registerVaultHandlers({ safeHandle });
    const r = await handlers["vault:list"]({});
    expect(listEntries).toHaveBeenCalled();
    expect(r).toEqual({ ok: true, entries: [] });
  });

  it("vault:set 非法 payload → invalid_payload", async () => {
    const { handlers, safeHandle } = collectHandlers();
    mod.registerVaultHandlers({ safeHandle });
    const r = await handlers["vault:set"]({}, null);
    expect(r).toEqual({ ok: false, reason: "invalid_payload" });
    expect(setEntry).not.toHaveBeenCalled();
  });

  it("vault:set 合法 payload 交给 setEntry", async () => {
    setEntry.mockResolvedValue({ ok: true, id: "a1" });
    const { handlers, safeHandle } = collectHandlers();
    mod.registerVaultHandlers({ safeHandle });
    const payload = { id: "a1", name: "github", value: "tok", upsert: true };
    const r = await handlers["vault:set"]({}, payload);
    expect(setEntry).toHaveBeenCalledWith(payload);
    expect(r).toEqual({ ok: true, id: "a1" });
  });

  it("vault:delete 透传 id", async () => {
    deleteEntry.mockResolvedValue({ ok: true });
    const { handlers, safeHandle } = collectHandlers();
    mod.registerVaultHandlers({ safeHandle });
    await handlers["vault:delete"]({}, "id-1");
    expect(deleteEntry).toHaveBeenCalledWith("id-1");
  });
});
