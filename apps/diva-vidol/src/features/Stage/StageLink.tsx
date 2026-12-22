'use client';

import type { VRMExpressionPresetName } from '@pixiv/three-vrm';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { Model } from '@/libs/vrmViewer/model';
import { useGlobalStore } from '@/store/global';

import {
  appendMouthChunk,
  epochToLocal,
  mapExpression,
  mapMotion,
  mouthValueAt,
  parseDisplayConfig,
  type MouthTimeline,
  type StageStateName,
} from './displayLink';

/**
 * 舞台显示桥：连 PENS 的本地显示总线（SSE），把 state/perform/speech/mouth/caption/stop
 * 落到 DivaVidol 的 Viewer/Model 上。
 *
 * 设计口径（docs/research/pens-audio-bus-msp.md v0.2.0）：
 * - 舞台不出声、不采集音频；口型由外部时间轴驱动（包络，不是音频）。
 * - 没有总线 / 连不上时只显示离线点，不阻塞渲染。
 */

interface StageEventPayload {
  type: string;
  [key: string]: unknown;
}

const EVENT_TYPES = ['hello', 'state', 'perform', 'speech', 'mouth', 'caption', 'stop'] as const;

function applyPerform(model: Model, event: StageEventPayload): void {
  const emote = model.emoteController;
  if (!emote) return;
  const args =
    event.args && typeof event.args === 'object' ? (event.args as Record<string, unknown>) : {};
  if (event.name === 'expression') {
    const expression = mapExpression(String(args.expression ?? args.value ?? 'neutral'));
    if (expression) emote.playEmotion(expression as unknown as VRMExpressionPresetName);
    return;
  }
  if (event.name === 'motion' || event.name === 'gesture') {
    const motion = mapMotion(String(args.motion ?? args.name ?? 'greeting'));
    if (motion) void emote.playMotion(motion);
  }
}

export default function StageLink() {
  const config = useMemo(
    () =>
      typeof window === 'undefined'
        ? { display: false as const }
        : parseDisplayConfig(window.location.hash),
    [],
  );
  const [caption, setCaption] = useState('');
  const [captionFinal, setCaptionFinal] = useState(true);
  const [stageState, setStageState] = useState<StageStateName>('idle');
  const [online, setOnline] = useState(false);

  const timelineRef = useRef<MouthTimeline | null>(null);
  const pendingPerformRef = useRef<StageEventPayload | null>(null);
  const captionTimerRef = useRef<number | null>(null);
  const installedModelRef = useRef<Model | null>(null);

  // 给 Model 装「外部口型」provider；模型是异步加载的，所以轮询到为止。
  useEffect(() => {
    if (!config.display) return;
    const viewer = useGlobalStore.getState().viewer;
    const provider = () => {
      const timeline = timelineRef.current;
      return timeline ? mouthValueAt(timeline, performance.now()) : 0;
    };

    const timer = window.setInterval(() => {
      const model = viewer.model;
      if (!model) return;
      if (installedModelRef.current !== model) {
        model.setMouthProvider(provider);
        installedModelRef.current = model;
      }
      const pending = pendingPerformRef.current;
      if (pending) {
        pendingPerformRef.current = null;
        applyPerform(model, pending);
      }
    }, 150);

    return () => {
      window.clearInterval(timer);
      const model = viewer.model;
      if (model && installedModelRef.current === model) model.setMouthProvider(null);
      installedModelRef.current = null;
      timelineRef.current = null;
    };
  }, [config.display]);

  useEffect(() => {
    if (!config.display || !config.busUrl || !config.token) return;
    let disposed = false;
    let source: EventSource | null = null;
    let attempt = 0;
    let retryTimer = 0;
    const busUrl = config.busUrl;
    const token = config.token;

    const clearCaptionLater = () => {
      if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
      captionTimerRef.current = window.setTimeout(() => setCaption(''), 10_000);
    };

    const handle = (type: string, event: StageEventPayload) => {
      if (disposed) return;
      switch (type) {
        case 'hello': {
          if (typeof event.state === 'string') setStageState(event.state as StageStateName);
          break;
        }
        case 'state': {
          if (typeof event.state === 'string') setStageState(event.state as StageStateName);
          break;
        }
        case 'perform': {
          const model = useGlobalStore.getState().viewer.model;
          if (model) applyPerform(model, event);
          else pendingPerformRef.current = event;
          break;
        }
        case 'speech': {
          if (event.phase === 'begin') {
            const t0Epoch = Number(event.t0_epoch_ms);
            if (Number.isFinite(t0Epoch) && typeof event.utterance_id === 'string') {
              timelineRef.current = {
                utteranceId: event.utterance_id,
                t0LocalMs: epochToLocal(t0Epoch, performance.now(), Date.now()),
                outputLatencyMs: Number(event.output_latency_ms) || 0,
                chunks: [],
              };
              setStageState('speaking');
            }
          } else {
            timelineRef.current = null;
          }
          break;
        }
        case 'mouth': {
          if (
            typeof event.utterance_id !== 'string' ||
            !Number.isFinite(Number(event.t_audio_ms)) ||
            !Number.isFinite(Number(event.step_ms)) ||
            !Array.isArray(event.values)
          ) {
            break;
          }
          const values = (event.values as unknown[]).map((value) => Number(value)).filter((value) => Number.isFinite(value));
          if (values.length === 0) break;
          const now = performance.now();
          if (!timelineRef.current) {
            // 后连上的页面可能错过 speech.begin：以当前块为准补一条时间轴，
            // 让口型从收到的这一块开始，而不是整段沉默。
            timelineRef.current = {
              utteranceId: event.utterance_id,
              t0LocalMs: now - Number(event.t_audio_ms),
              outputLatencyMs: 0,
              chunks: [],
            };
            setStageState('speaking');
          }
          const timeline = timelineRef.current;
          if (!timeline || timeline.utteranceId !== event.utterance_id) break;
          timelineRef.current = appendMouthChunk(
            timeline,
            {
              tAudioMs: Number(event.t_audio_ms),
              stepMs: Number(event.step_ms),
              values,
            },
            now,
          );
          break;
        }
        case 'caption': {
          if (typeof event.text === 'string' && event.text.trim()) {
            setCaption(event.text);
            // partial 字幕用斜体/半透明显示；final 替换时恢复正文样式。
            setCaptionFinal(event.final !== false);
            clearCaptionLater();
          }
          break;
        }
        case 'stop': {
          timelineRef.current = null;
          setCaption('');
          setCaptionFinal(true);
          setStageState('idle');
          const model = useGlobalStore.getState().viewer.model;
          model?.stopSpeak();
          break;
        }
        default:
          break;
      }
    };

    const connect = () => {
      if (disposed) return;
      source = new EventSource(`${busUrl}/stage/events?token=${encodeURIComponent(token)}`);
      source.onopen = () => {
        attempt = 0;
        setOnline(true);
      };
      source.onerror = () => {
        setOnline(false);
        source?.close();
        source = null;
        if (disposed) return;
        attempt += 1;
        const delay = Math.min(10_000, 500 * 2 ** Math.min(attempt, 4));
        retryTimer = window.setTimeout(connect, delay);
      };
      for (const type of EVENT_TYPES) {
        source.addEventListener(type, (event) => {
          try {
            const payload = JSON.parse((event as MessageEvent).data) as StageEventPayload;
            handle(type, payload);
          } catch {
            // 坏包不炸页面；总线那边已经校验过，这里只防御性忽略。
          }
        });
      }
    };

    connect();
    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
      source?.close();
      source = null;
    };
  }, [config.busUrl, config.display, config.token]);

  if (!config.display) return null;

  return (
    <div
      aria-live="polite"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 30,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        alignItems: 'center',
        padding: '0 48px 12vh',
      }}
    >
      <div
        title={online ? '显示总线已连接' : '显示总线离线'}
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 10px',
          borderRadius: 999,
          background: 'rgba(12, 16, 22, 0.55)',
          color: 'rgba(255, 255, 255, 0.78)',
          fontSize: 11,
          letterSpacing: 0.4,
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: online ? '#54d08a' : '#d05b5b',
          }}
        />
        {stageState === 'idle' ? '待机' : stageState === 'listening' ? '听着' : stageState === 'thinking' ? '想着' : '说着'}
      </div>
      {caption ? (
        <div
          style={{
            maxWidth: 880,
            padding: '14px 26px',
            borderRadius: 18,
            background: 'rgba(12, 16, 22, 0.62)',
            color: '#fff',
            fontSize: 26,
            lineHeight: 1.5,
            fontStyle: captionFinal ? 'normal' : 'italic',
            opacity: captionFinal ? 1 : 0.7,
            textAlign: 'center',
            textShadow: '0 2px 10px rgba(0, 0, 0, 0.45)',
            backdropFilter: 'blur(2px)',
          }}
        >
          {caption}
        </div>
      ) : null}
    </div>
  );
}
