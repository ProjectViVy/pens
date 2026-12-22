import { describe, expect, it } from 'vitest';

import { MotionPresetName } from '@/libs/emoteController/motionPresetMap';

import {
  appendMouthChunk,
  clockToAudioMs,
  epochToLocal,
  interpEnvelope,
  MOUTH_STALE_MS,
  mapExpression,
  mapMotion,
  mouthValueAt,
  parseDisplayConfig,
  type MouthTimeline,
} from './displayLink';

describe('parseDisplayConfig', () => {
  it('从 hash 读显示模式与总线参数', () => {
    const config = parseDisplayConfig('#display=1&pensStage=http://127.0.0.1:9&pensToken=abc');
    expect(config.display).toBe(true);
    expect(config.busUrl).toBe('http://127.0.0.1:9');
    expect(config.token).toBe('abc');
  });

  it('空 hash / 缺参数 → 普通模式', () => {
    expect(parseDisplayConfig('').display).toBe(false);
    expect(parseDisplayConfig('#display=0').display).toBe(false);
    expect(parseDisplayConfig('#pensStage=http://x').display).toBe(false);
  });

  it('有总线地址与令牌但没有 display=1 也算显示模式', () => {
    expect(parseDisplayConfig('#pensStage=http://x&pensToken=t').display).toBe(true);
  });
});

describe('interpEnvelope', () => {
  it('区间内线性插值，端点与越界取边界', () => {
    const values = [0, 1, 0];
    expect(interpEnvelope(values, 100, 0)).toBe(0);
    expect(interpEnvelope(values, 100, 50)).toBe(0.5);
    expect(interpEnvelope(values, 100, 100)).toBe(1);
    expect(interpEnvelope(values, 100, 150)).toBe(0.5);
    expect(interpEnvelope(values, 100, 250)).toBe(0);
    expect(interpEnvelope(values, 100, 9999)).toBe(0);
  });

  it('空数组 / 非法步长返回 0', () => {
    expect(interpEnvelope([], 40, 0)).toBe(0);
    expect(interpEnvelope([1], 0, 10)).toBe(0);
  });
});

describe('mapExpression / mapMotion', () => {
  it('只放行 VRM 情绪名', () => {
    expect(mapExpression('happy')).toBe('happy');
    expect(mapExpression('NEUTRAL')).toBe('neutral');
    expect(mapExpression('blink')).toBeUndefined();
    expect(mapExpression('')).toBeUndefined();
  });

  it('语义动作名映射到预设；未知名返回 undefined', () => {
    expect(mapMotion('greeting')).toBe(MotionPresetName.FemaleGreeting);
    expect(mapMotion('think')).toBe(MotionPresetName.FemaleAppeal);
    expect(mapMotion('female_happy')).toBe(MotionPresetName.FemaleHappy);
    expect(mapMotion('nope')).toBeUndefined();
  });
});

describe('时钟换算', () => {
  it('epoch → performance 坐标系', () => {
    expect(epochToLocal(5400, 1000, 5000)).toBe(1400);
  });

  it('扣掉输出延迟', () => {
    expect(clockToAudioMs(1400, 1000, 0)).toBe(400);
    expect(clockToAudioMs(1400, 1000, 60)).toBe(340);
    expect(clockToAudioMs(1400, 1000, Number.NaN)).toBe(400);
  });
});

describe('mouthValueAt / appendMouthChunk', () => {
  const timeline = (): MouthTimeline => ({
    utteranceId: 'u1',
    t0LocalMs: 1000,
    outputLatencyMs: 0,
    chunks: [
      { tAudioMs: 0, stepMs: 100, values: [0, 1, 0, 1] },
      { tAudioMs: 400, stepMs: 100, values: [0, 0, 1, 0] },
    ],
  });

  it('按音频时间取插值；未开始与越界都闭嘴', () => {
    expect(mouthValueAt(timeline(), 900)).toBe(0); // 还没到 t0
    expect(mouthValueAt(timeline(), 1050)).toBe(0.5); // 50ms
    expect(mouthValueAt(timeline(), 1300)).toBe(1); // 300ms → 第 4 个采样
    expect(mouthValueAt(timeline(), 1800)).toBe(0); // 越界
  });

  it('追加后按时间排序，过期块被清掉', () => {
    const sorted = appendMouthChunk(
      timeline(),
      { tAudioMs: 300, stepMs: 100, values: [0, 1, 0, 0] },
      1400,
      4000,
    );
    expect(sorted.chunks.map((chunk) => chunk.tAudioMs)).toEqual([0, 300, 400]);

    const pruned = appendMouthChunk(
      timeline(),
      { tAudioMs: 3000, stepMs: 100, values: [0, 1, 0, 0] },
      5000,
      1000,
    );
    expect(pruned.chunks.map((chunk) => chunk.tAudioMs)).toEqual([3000]);
  });

  it('缺包超过 150ms 口型归中（不会卡在半张）', () => {
    const fresh = appendMouthChunk(timeline(), { tAudioMs: 0, stepMs: 100, values: [1] }, 1050);
    expect(fresh.lastChunkAtMs).toBe(1050);
    expect(mouthValueAt(fresh, 1050)).toBe(1);
    expect(mouthValueAt(fresh, 1050 + MOUTH_STALE_MS - 1)).toBe(1);
    expect(mouthValueAt(fresh, 1050 + MOUTH_STALE_MS + 1)).toBe(0);
  });
});
