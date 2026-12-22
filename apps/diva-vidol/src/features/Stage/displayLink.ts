import { MotionPresetName } from '@/libs/emoteController/motionPresetMap';

/**
 * 显示总线（PENS 本地 SSE）的纯函数部分：解析配置、口型时间轴、表演映射。
 *
 * 事件 schema 见 docs/research/pens-audio-bus-msp.md v0.2.0（msp/stage）：
 * state / perform / speech / mouth / caption / stop。这里不连网络，便于单测。
 */

export type StageStateName = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface DisplayConfig {
  display: boolean;
  busUrl?: string;
  token?: string;
}

export interface MouthChunk {
  /** 这一块第一个采样对应的音频时间（毫秒，从 speech.begin 的 t0 起算） */
  tAudioMs: number;
  /** 相邻采样的时间间隔（毫秒） */
  stepMs: number;
  /** 0..1 的口型开合权重 */
  values: number[];
}

export interface MouthTimeline {
  utteranceId: string;
  /** speech.begin 的音频零点换算到本页 performance.now() 的时间 */
  t0LocalMs: number;
  /** 扬声器输出延迟（毫秒），舞台整体后移这么多 */
  outputLatencyMs: number;
  chunks: MouthChunk[];
  /** 最近一次收到 mouth 包的本页时间（performance.now）；缺包超过阈值就归中 */
  lastChunkAtMs?: number;
}

/** 口型包断流的阈值：超过这段时间没有新包，嘴回到中立（避免卡在半张）。 */
export const MOUTH_STALE_MS = 150;

/** 从 location.hash 里读显示模式配置；recognize 不到就是普通模式。 */
export function parseDisplayConfig(hash: string): DisplayConfig {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const busUrl = params.get('pensStage') || undefined;
  const token = params.get('pensToken') || undefined;
  const display = params.get('display') === '1' || Boolean(busUrl && token);
  return { display, busUrl, token };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/** 在等间隔采样里线性插值；区间外取端点（调用方负责在收尾时归零）。 */
export function interpEnvelope(values: number[], stepMs: number, tMs: number): number {
  if (!Array.isArray(values) || values.length === 0 || !(stepMs > 0)) return 0;
  if (tMs <= 0) return clamp01(values[0]);
  const index = tMs / stepMs;
  const i = Math.floor(index);
  if (i >= values.length - 1) return clamp01(values[values.length - 1]);
  const frac = index - i;
  return clamp01(values[i] * (1 - frac) + values[i + 1] * frac);
}

/** 舞台语义动作名 → DivaVidol 的 MotionPresetName；未知返回 undefined。 */
export function mapMotion(name: string): MotionPresetName | undefined {
  const normalized = String(name || '')
    .trim()
    .toLowerCase();
  if (!normalized) return undefined;
  const aliases: Record<string, MotionPresetName> = {
    idle: MotionPresetName.Idle,
    greeting: MotionPresetName.FemaleGreeting,
    greet: MotionPresetName.FemaleGreeting,
    think: MotionPresetName.FemaleAppeal,
    thinking: MotionPresetName.FemaleAppeal,
    appeal: MotionPresetName.FemaleAppeal,
    happy: MotionPresetName.FemaleHappy,
    angry: MotionPresetName.FemaleAngry,
    kiss: MotionPresetName.FemaleKiss,
  };
  if (aliases[normalized]) return aliases[normalized];
  const known = Object.values(MotionPresetName) as string[];
  return known.includes(normalized) ? (normalized as MotionPresetName) : undefined;
}

const EXPRESSIONS = ['happy', 'sad', 'angry', 'surprised', 'relaxed', 'neutral'] as const;
export type StageExpressionName = (typeof EXPRESSIONS)[number];

/** 只放行 VRM 预设里确实存在的情绪名（眨眼/口型之类不是情绪）。 */
export function mapExpression(name: string): StageExpressionName | undefined {
  const normalized = String(name || '')
    .trim()
    .toLowerCase();
  return (EXPRESSIONS as readonly string[]).includes(normalized)
    ? (normalized as StageExpressionName)
    : undefined;
}

/** epoch 时间 → 本页 performance.now() 坐标系（同机，只需一次换算）。 */
export function epochToLocal(t0EpochMs: number, nowPerfMs: number, nowEpochMs: number): number {
  return nowPerfMs + (t0EpochMs - nowEpochMs);
}

/** 当前音频时间（相对 speech.begin 的 t0，已扣掉输出延迟）。 */
export function clockToAudioMs(
  nowPerfMs: number,
  t0LocalMs: number,
  outputLatencyMs: number,
): number {
  const latency = Number.isFinite(outputLatencyMs) ? outputLatencyMs : 0;
  return nowPerfMs - t0LocalMs - latency;
}

/** 取当前音频时刻该有的口型权重；没有覆盖到就闭嘴。缺包超过 MOUTH_STALE_MS 也归中。 */
export function mouthValueAt(timeline: MouthTimeline, nowPerfMs: number): number {
  const audioMs = clockToAudioMs(nowPerfMs, timeline.t0LocalMs, timeline.outputLatencyMs);
  if (audioMs < 0) return 0;
  if (typeof timeline.lastChunkAtMs === 'number' && nowPerfMs - timeline.lastChunkAtMs > MOUTH_STALE_MS) return 0;
  for (const chunk of timeline.chunks) {
    const span = chunk.stepMs * chunk.values.length;
    if (audioMs >= chunk.tAudioMs && audioMs < chunk.tAudioMs + span) {
      return interpEnvelope(chunk.values, chunk.stepMs, audioMs - chunk.tAudioMs);
    }
  }
  return 0;
}

/** 合并新到的一块口型；过期的块（终点早于 now）直接丢掉，避免越攒越多。 */
export function appendMouthChunk(
  timeline: MouthTimeline,
  chunk: MouthChunk,
  nowPerfMs: number,
  keepWindowMs = 4000,
): MouthTimeline {
  const cutoff = clockToAudioMs(nowPerfMs, timeline.t0LocalMs, timeline.outputLatencyMs) - keepWindowMs;
  const chunks = timeline.chunks
    .concat(chunk)
    .filter((item) => item.tAudioMs + item.stepMs * item.values.length >= cutoff)
    .sort((a, b) => a.tAudioMs - b.tAudioMs);
  return { ...timeline, chunks, lastChunkAtMs: nowPerfMs };
}
