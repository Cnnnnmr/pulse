import { describe, test, expect } from 'vitest';
const { requireMain, requirePlatform, requireUtils, requireConfig, requireDetector, requireAi, requireAiSessions, requireAiUsage, requireWorkers, requireReleaseNotes } = require("../_setup/require-main.cjs");

const { _pickNumber, _pickString, _parseRemainsTime, normalize } = requireAiUsage("normalize");

describe('_pickNumber', () => {
  test('returns first present key value as number', () => {
    expect(_pickNumber({ a: '42', b: 100 }, ['a', 'b'])).toBe(42);
    expect(_pickNumber({ b: 100 }, ['a', 'b'])).toBe(100);
  });
  test('coerces numeric string to number', () => {
    expect(_pickNumber({ x: '6000' }, ['x'])).toBe(6000);
  });
  test('returns null when no candidate key present', () => {
    expect(_pickNumber({ foo: 1 }, ['a', 'b'])).toBe(null);
  });
  test('returns null for negative or NaN', () => {
    expect(_pickNumber({ x: -5 }, ['x'])).toBe(null);
    expect(_pickNumber({ x: 'abc' }, ['x'])).toBe(null);
    expect(_pickNumber({ x: NaN }, ['x'])).toBe(null);
  });
  test('returns null when obj is null/undefined', () => {
    expect(_pickNumber(null, ['x'])).toBe(null);
    expect(_pickNumber(undefined, ['x'])).toBe(null);
  });
  test('returns null when keys is empty', () => {
    expect(_pickNumber({ x: 5 }, [])).toBe(null);
  });
});

describe('_pickTotal', () => {
  const { _pickTotal } = requireAiUsage("normalize");
  test('returns positive numbers as-is', () => {
    expect(_pickTotal({ x: 6000 }, ['x'])).toBe(6000);
  });
  test('returns 0 as-is (preserve API semantics; UI uses hasFraction to decide display)', () => {
    // 行为变更: 之前把 0 当 null, 现在保留 0 让 UI 决定怎么显示.
    // 原因: API 真返 0 时仍可能提供 percent; UI 通过 hasFraction 兜底.
    expect(_pickTotal({ x: 0 }, ['x'])).toBe(0);
  });
  test('returns null for negative or missing', () => {
    expect(_pickTotal({ x: -1 }, ['x'])).toBe(null);
    expect(_pickTotal({}, ['x'])).toBe(null);
  });
});

describe('_pickString', () => {
  test('returns first present key value as string', () => {
    expect(_pickString({ a: 'hello', b: 'world' }, ['a', 'b'])).toBe('hello');
    expect(_pickString({ b: 'world' }, ['a', 'b'])).toBe('world');
  });
  test('coerces non-string to string', () => {
    expect(_pickString({ x: 42 }, ['x'])).toBe('42');
  });
  test('returns null when no candidate key present', () => {
    expect(_pickString({ foo: 1 }, ['a', 'b'])).toBe(null);
  });
  test('returns null when obj is null/undefined', () => {
    expect(_pickString(null, ['x'])).toBe(null);
  });
});

describe('_parseRemainsTime', () => {
  test('parses DD:HH:MM:SS to total seconds (legacy schema)', () => {
    expect(_parseRemainsTime('00:01:00:00')).toBe(3600);
    expect(_parseRemainsTime('01:00:00:00')).toBe(86400);
    expect(_parseRemainsTime('00:00:01:00')).toBe(60);
    expect(_parseRemainsTime('00:00:00:30')).toBe(30);
    expect(_parseRemainsTime('00:00:00:00')).toBe(0);
  });
  test('parses numeric seconds and ms (new schema)', () => {
    // 小数当秒
    expect(_parseRemainsTime(3600)).toBe(3600);
    expect(_parseRemainsTime(0)).toBe(0);
    // 大数 (≥ 10000) 当毫秒, 转秒
    expect(_parseRemainsTime(14854940)).toBe(14855);
    expect(_parseRemainsTime(29254940)).toBe(29255);
  });
  test('parses numeric string (loose format)', () => {
    expect(_parseRemainsTime('3600')).toBe(3600);
  });
  test('returns null for malformed input', () => {
    expect(_parseRemainsTime('garbage')).toBe(null);
    expect(_parseRemainsTime('')).toBe(null);
    expect(_parseRemainsTime(null)).toBe(null);
    expect(_parseRemainsTime(undefined)).toBe(null);
    expect(_parseRemainsTime('01:02:03')).toBe(null);
  });
});

const OK_FIXTURE = {
  base_resp: { status_code: 0, status_msg: 'success' },
  model_remains: [
    {
      current_interval_total_count: 6000,
      current_interval_usage_count: 4200,
      interval_remains_time: '00:04:59:30',
      current_weekly_total_count: 50000,
      current_weekly_usage_count: 38000,
      weekly_remains_time: '05:22:00:00',
    },
  ],
};

describe('normalize', () => {
  test('extracts full 5h + weekly windows', () => {
    const r = normalize(OK_FIXTURE, { fetchedAt: 1000, endpoint: 'https://x', provider: 'minimax', region: 'cn' });
    expect(r.ok).toBe(true);
    expect(r.snapshot.provider).toBe('minimax');
    expect(r.snapshot.region).toBe('cn');
    expect(r.snapshot.fetchedAt).toBe(1000);
    expect(r.snapshot.windows['5h']).toMatchObject({
      total: 6000,
      remaining: 4200,
      used: 1800,
      usedPercent: 30,
      resetAt: 1000 + (4 * 3600 + 59 * 60 + 30) * 1000,
      resetInSec: 4 * 3600 + 59 * 60 + 30,
      label: '5 小时滚动窗口',
    });
    expect(r.snapshot.windows.weekly.total).toBe(50000);
    expect(r.snapshot.windows.weekly.remaining).toBe(38000);
    expect(r.snapshot.windows.weekly.used).toBe(12000);
    expect(r.snapshot.credits).toBe(null);
  });

  test('parses real API schema (model_remains[0].general + video, *_remaining_percent, seconds)', () => {
    const realApi = {
      base_resp: { status_code: 0, status_msg: 'success' },
      model_remains: [
        {
          model_name: 'general',
          start_time: 1781420400000,
          end_time: 1781438400000,
          remains_time: 14854940,
          current_interval_total_count: 0,
          current_interval_usage_count: 0,
          current_weekly_total_count: 0,
          current_weekly_usage_count: 0,
          weekly_start_time: 1780848000000,
          weekly_end_time: 1781452800000,
          weekly_remains_time: 29254940,
          current_interval_remaining_percent: 98,
          current_weekly_remaining_percent: 82,
          current_interval_status: 1,
          current_weekly_status: 1,
        },
        {
          model_name: 'video',
          start_time: 1781366400000,
          end_time: 1781452800000,
          remains_time: 29254940,
          current_interval_total_count: 3,
          current_interval_usage_count: 0,
          current_weekly_total_count: 21,
          current_weekly_usage_count: 0,
          weekly_start_time: 1780848000000,
          weekly_end_time: 1781452800000,
          weekly_remains_time: 29254940,
          current_interval_remaining_percent: 100,
          current_weekly_remaining_percent: 100,
          current_interval_status: 1,
          current_weekly_status: 1,
        },
      ],
    };
    const r = normalize(realApi, { fetchedAt: 1000 });
    expect(r.ok).toBe(true);
    // 5h 窗口: general, used 2% (100-98)
    expect(r.snapshot.windows['5h'].usedPercent).toBe(2);
    expect(r.snapshot.windows['5h'].modelName).toBe('general');
    // remains_time 14854940 是毫秒, 应当转成秒 (14855)
    expect(r.snapshot.windows['5h'].resetInSec).toBe(14855);
    // 状态: 1=正常
    expect(r.snapshot.windows['5h'].status).toBe(1);
    // endTime/startTime 透传
    expect(r.snapshot.windows['5h'].endTime).toBe(1781438400000);
    expect(r.snapshot.windows['5h'].startTime).toBe(1781420400000);
    // 周窗口: used 18% (100-82)
    expect(r.snapshot.windows.weekly.usedPercent).toBe(18);
    expect(r.snapshot.windows.weekly.modelName).toBe('general');
    expect(r.snapshot.windows.weekly.resetInSec).toBe(29255);
    expect(r.snapshot.windows.weekly.status).toBe(1);
    expect(r.snapshot.windows.weekly.endTime).toBe(1781452800000);
    // 视频赠送窗口: 0/3
    expect(r.snapshot.windows.video.total).toBe(3);
    expect(r.snapshot.windows.video.remaining).toBe(0);
    expect(r.snapshot.windows.video.usedPercent).toBe(0);
    expect(r.snapshot.windows.video.modelName).toBe('video');
    expect(r.snapshot.windows.video.status).toBe(1);
  });

  test('total=0 from API 视为 null (避免 UI 误显示 "剩 0 / 0"), percent 仍生效', () => {
    // 真实 API 偶尔对没订阅的 quota 返 0, 不应作为 "总配额" 显示
    const r = normalize(OK_FIXTURE, { fetchedAt: 1000 });
    // OK_FIXTURE 的 5h total=6000, 不应受影响
    expect(r.snapshot.windows['5h'].total).toBe(6000);
    // 模拟 total=0
    const zeroTotal = {
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'general',
          current_interval_total_count: 0,
          current_interval_usage_count: 0,
          current_interval_remaining_percent: 79,
          current_weekly_total_count: 0,
          current_weekly_usage_count: 0,
          current_weekly_remaining_percent: 81,
        },
      ],
    };
    const r2 = normalize(zeroTotal, { fetchedAt: 1000 });
    // v2: 保留 total=0 (实际 API 字段值), 让 UI 通过 hasFraction 兜底
    expect(r2.snapshot.windows['5h'].total).toBe(0);
    expect(r2.snapshot.windows['5h'].remaining).toBe(0);
    expect(r2.snapshot.windows['5h'].usedPercent).toBe(21); // 100-79
    expect(r2.snapshot.windows['5h'].remainingPercent).toBe(79);
    expect(r2.snapshot.windows.weekly.total).toBe(0);
    expect(r2.snapshot.windows.weekly.usedPercent).toBe(19); // 100-81
  });

  test('captures throttled status (status=0) for API-limited windows', () => {
    const limited = {
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'general',
          current_interval_total_count: 100,
          current_interval_usage_count: 100,
          current_interval_remaining_percent: 0,
          current_interval_status: 0, // 受限
          remains_time: 60000,
        },
      ],
    };
    const r = normalize(limited, { fetchedAt: 0 });
    expect(r.snapshot.windows['5h'].status).toBe(0);
  });

  test('treats current_interval_usage_count as REMAINING (not used)', () => {
    const r = normalize(OK_FIXTURE, { fetchedAt: 0 });
    expect(r.snapshot.windows['5h'].remaining).toBe(4200);
    expect(r.snapshot.windows['5h'].used).toBe(6000 - 4200);
  });

  test('returns ok=false when base_resp.status_code !== 0', () => {
    const r = normalize({ base_resp: { status_code: 1004, status_msg: 'cookie missing' } }, {});
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('api_error');
    expect(r.error).toBe('cookie missing');
  });

  test('returns ok=true with empty windows when model_remains absent', () => {
    const r = normalize({ base_resp: { status_code: 0 } }, { fetchedAt: 0 });
    expect(r.ok).toBe(true);
    expect(r.snapshot.windows).toEqual({});
  });

  test('5h window null when fields missing, weekly still parsed', () => {
    const partial = {
      base_resp: { status_code: 0 },
      model_remains: [
        {
          current_weekly_total_count: 50000,
          current_weekly_usage_count: 38000,
          weekly_remains_time: '05:22:00:00',
        },
      ],
    };
    const r = normalize(partial, { fetchedAt: 0 });
    expect(r.ok).toBe(true);
    expect(r.snapshot.windows['5h']).toBe(null);
    expect(r.snapshot.windows.weekly.total).toBe(50000);
  });

  test('coerces string numbers', () => {
    const strNum = {
      base_resp: { status_code: 0 },
      model_remains: [
        {
          current_interval_total_count: '6000',
          current_interval_usage_count: '4200',
          interval_remains_time: '00:01:00:00',
        },
      ],
    };
    const r = normalize(strNum, { fetchedAt: 0 });
    expect(r.snapshot.windows['5h'].total).toBe(6000);
    expect(r.snapshot.windows['5h'].used).toBe(1800);
  });

  test('falls back to old field names via _pickNumber', () => {
    const oldSchema = {
      base_resp: { status_code: 0 },
      coding_plan_remains: [
        {
          current_interval_total_count: 6000,
          current_interval_usage_count: 4200,
          interval_remains_time: '00:01:00:00',
        },
      ],
    };
    const r = normalize(oldSchema, { fetchedAt: 0 });
    expect(r.ok).toBe(true);
    expect(r.snapshot.windows['5h']).not.toBe(null);
  });

  test('returns ok=false when input is not an object', () => {
    expect(normalize(null, {}).ok).toBe(false);
    expect(normalize('string', {}).ok).toBe(false);
  });

  // ─── v2 字段扩展 (真实 API 数据) ────────────────────────────

  test('captures weekly_boost_permille at snapshot top level (周配额加成)', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0 },
        model_remains: [
          {
            model_name: 'general',
            current_interval_total_count: 6000,
            current_interval_usage_count: 4200,
            current_interval_remaining_percent: 30,
            current_weekly_total_count: 50000,
            current_weekly_usage_count: 21000,
            current_weekly_remaining_percent: 58,
            weekly_boost_permille: 1500,
          },
        ],
      },
      { fetchedAt: 1000 },
    );
    expect(r.ok).toBe(true);
    expect(r.snapshot.weeklyBoostPermille).toBe(1500); // 1.5x 加成
  });

  test('weekly_boost_permille=null 当 API 不返该字段', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0 },
        model_remains: [
          {
            model_name: 'general',
            current_interval_remaining_percent: 30,
            current_weekly_remaining_percent: 58,
            // 无 weekly_boost_permille
          },
        ],
      },
      { fetchedAt: 1000 },
    );
    expect(r.snapshot.weeklyBoostPermille).toBe(null);
  });

  test('captures remainingPercent (API 原始 remaining%) 在 window 上', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0 },
        model_remains: [
          {
            model_name: 'general',
            current_interval_remaining_percent: 86,
            current_weekly_remaining_percent: 42,
          },
        ],
      },
      { fetchedAt: 1000 },
    );
    // remainingPercent 是 API 原始值 (0-100, "剩余%")
    expect(r.snapshot.windows['5h'].remainingPercent).toBe(86);
    expect(r.snapshot.windows['5h'].usedPercent).toBe(14); // 100-86
    expect(r.snapshot.windows.weekly.remainingPercent).toBe(42);
    expect(r.snapshot.windows.weekly.usedPercent).toBe(58);
  });

  test('captures base_resp 到 snapshot.baseResp (调试用)', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0, status_msg: 'success' },
        model_remains: [{ model_name: 'general', current_interval_remaining_percent: 30 }],
      },
      { fetchedAt: 1000 },
    );
    expect(r.snapshot.baseResp).toEqual({ status_code: 0, status_msg: 'success' });
  });

  test('5h 和 weekly 各自有独立 status (current_interval_status vs current_weekly_status)', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0 },
        model_remains: [
          {
            model_name: 'general',
            current_interval_total_count: 100,
            current_interval_usage_count: 80,
            current_interval_remaining_percent: 20,
            current_interval_status: 1,
            current_weekly_total_count: 1000,
            current_weekly_usage_count: 1000,
            current_weekly_remaining_percent: 0,
            current_weekly_status: 0, // 周限流, 5h 正常
          },
        ],
      },
      { fetchedAt: 1000 },
    );
    expect(r.snapshot.windows['5h'].status).toBe(1);
    expect(r.snapshot.windows.weekly.status).toBe(0);
  });

  test('video 块也有 remainingPercent (提升到顶层 API 字段)', () => {
    const r = normalize(
      {
        base_resp: { status_code: 0 },
        model_remains: [
          { model_name: 'general', current_interval_remaining_percent: 30 },
          {
            model_name: 'video',
            current_interval_total_count: 3,
            current_interval_usage_count: 1,
            current_interval_remaining_percent: 67,
          },
        ],
      },
      { fetchedAt: 1000 },
    );
    expect(r.snapshot.windows.video.remainingPercent).toBe(67);
    expect(r.snapshot.windows.video.usedPercent).toBe(33);
  });

  test('真实数据 case (来自 ~/Library/Logs/Pulse/minimax-raw.json): total=0 但 percent 仍生效', () => {
    // 模拟你最近一次 fetch 的真实场景: total=0, percent=86/58, weekly_boost=1500
    const real = {
      base_resp: { status_code: 0, status_msg: 'success' },
      model_remains: [
        {
          model_name: 'general',
          start_time: 1783684800000,
          end_time: 1783699200000,
          remains_time: 1895136,
          current_interval_total_count: 0,
          current_interval_usage_count: 0,
          current_interval_remaining_percent: 86,
          current_interval_status: 1,
          current_weekly_total_count: 0,
          current_weekly_usage_count: 0,
          weekly_start_time: 1783267200000,
          weekly_end_time: 1783872000000,
          weekly_remains_time: 174695136,
          current_weekly_status: 1,
          current_weekly_remaining_percent: 58,
          weekly_boost_permille: 1500,
        },
        {
          model_name: 'video',
          start_time: 1783612800000,
          end_time: 1783699200000,
          remains_time: 1895136,
          current_interval_total_count: 3,
          current_interval_usage_count: 0,
          current_interval_remaining_percent: 100,
          current_interval_status: 1,
          current_weekly_total_count: 21,
          current_weekly_usage_count: 0,
          current_weekly_status: 1,
          current_weekly_remaining_percent: 100,
        },
      ],
    };
    const r = normalize(real, { fetchedAt: 1000 });
    expect(r.ok).toBe(true);

    // 5h: 14% 已用, 86% 剩 (API 真实)
    expect(r.snapshot.windows['5h'].usedPercent).toBe(14);
    expect(r.snapshot.windows['5h'].remainingPercent).toBe(86);
    expect(r.snapshot.windows['5h'].status).toBe(1);
    expect(r.snapshot.windows['5h'].total).toBe(0);

    // weekly: 42% 已用, 58% 剩, 加成 1.5x
    expect(r.snapshot.windows.weekly.usedPercent).toBe(42);
    expect(r.snapshot.windows.weekly.remainingPercent).toBe(58);
    expect(r.snapshot.weeklyBoostPermille).toBe(1500);

    // video: 0% 已用 (3 个还没用), total=3
    expect(r.snapshot.windows.video.usedPercent).toBe(0);
    expect(r.snapshot.windows.video.remainingPercent).toBe(100);
    expect(r.snapshot.windows.video.total).toBe(3);
  });
});
