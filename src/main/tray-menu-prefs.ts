/**
 * src/main/tray-menu-prefs.ts — Tray 菜单配置 v1.
 *
 * 单一真相: segment key 列表 (updates/ai_usage/check_action/config_action).
 * (v3.4: metals 段已随投资模块移除; 老落盘 segments.metals 被 normalize 静默丢弃)
 * 锁死的 2 项 (打开面板 / 退出) **不进** schema,也不进 TRAY_SEGMENTS —
 * buildMenu 永远渲染,根本不读 prefs.
 *
 * state.json.tray_menu_prefs = { version: 1, segments: { [key]: boolean } }
 *
 * normalizePrefs 纯函数: 未知 key 静默丢弃,缺失 key 补默认 true,非 boolean value 补 true.
 * 锁死 key 不存在于此 schema — 锁死在 buildMenu 硬编码里.
 */

export type TrayPrefs = {
  version: number;
  segments: Record<string, boolean>;
};

export const TRAY_SEGMENTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "updates", label: "🔄 检查更新" },
  { key: "ai_usage", label: "📊 AI 用量" },
  { key: "check_action", label: "检查更新(按钮)" },
  { key: "config_action", label: "打开配置文件" },
];

export const DEFAULT_PREFS: TrayPrefs = Object.freeze({
  version: 1,
  segments: Object.freeze(
    Object.fromEntries(TRAY_SEGMENTS.map((s: any) => [s.key, true])),
  ) as Record<string, boolean>,
});

export function normalizePrefs(input: unknown): TrayPrefs {
  if (!input || typeof input !== "object" || !(input as any).segments) return DEFAULT_PREFS;
  const segs = (input as any).segments;
  if (typeof segs !== "object" || Array.isArray(segs)) return DEFAULT_PREFS;
  const out: TrayPrefs = { version: 1, segments: {} };
  for (const s of TRAY_SEGMENTS) {
    const v = segs[s.key];
    out.segments[s.key] = typeof v === "boolean" ? v : true;
  }
  return out;
}

// ponytail: 无 module.exports — 本文件被 renderer ESM 直接 import；
//   main/tests 走 export + dist-test/esbuild bundle，不需要 CJS 双导出。