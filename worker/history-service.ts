import {
  appendSampleAndRollup,
  buildRecordedHistoryAnalysis,
  buildSampleFromMarketSnapshot,
  type HistoryLiveState,
} from '../src/lib/finanzas/history';
import type {
  HistoricalSnapshot,
  HistoryMode,
  RecordedDailySummary,
} from '../src/lib/finanzas/types';
import type { WorkerEnv } from './env';
import { getMarketSnapshot } from './market-service';

const KV_LIVE_KEY = 'history:live:v1';
const KV_DAILY_KEY = 'history:daily:v1';
const SAMPLE_STALE_INTERVAL_MS = 25 * 60 * 1000;
const MANUAL_RECORD_COOLDOWN_MS = 60 * 1000;

let memoryLiveState: HistoryLiveState = {
  intraday: [],
  dayBufferDateAr: null,
  dayBuffer: [],
  updatedAtMs: 0,
};
let memoryDailyState: RecordedDailySummary[] = [];

export function normalizeHistoryMode(raw: string | null): HistoryMode {
  if (raw === '24h' || raw === '30d' || raw === 'forecast24h') {
    return raw;
  }
  return '24h';
}

async function loadStoredHistoryState(env: WorkerEnv): Promise<{
  live: HistoryLiveState;
  daily: RecordedDailySummary[];
  storageMode: 'kv' | 'memory';
}> {
  const kv = env.FINANZAS_HISTORY;
  if (!kv) {
    return {
      live: memoryLiveState,
      daily: memoryDailyState,
      storageMode: 'memory',
    };
  }

  try {
    const [rawLive, rawDaily] = await Promise.all([
      kv.get(KV_LIVE_KEY, 'json'),
      kv.get(KV_DAILY_KEY, 'json'),
    ]);

    const live: HistoryLiveState =
      rawLive &&
      typeof rawLive === 'object' &&
      Array.isArray((rawLive as HistoryLiveState).intraday)
        ? {
            intraday: (rawLive as HistoryLiveState).intraday,
            dayBufferDateAr:
              typeof (rawLive as HistoryLiveState).dayBufferDateAr === 'string'
                ? (rawLive as HistoryLiveState).dayBufferDateAr
                : null,
            dayBuffer: Array.isArray((rawLive as HistoryLiveState).dayBuffer)
              ? (rawLive as HistoryLiveState).dayBuffer
              : [],
            updatedAtMs: Number((rawLive as HistoryLiveState).updatedAtMs) || 0,
          }
        : {
            intraday: [],
            dayBufferDateAr: null,
            dayBuffer: [],
            updatedAtMs: 0,
          };

    const daily: RecordedDailySummary[] = Array.isArray(rawDaily)
      ? (rawDaily as RecordedDailySummary[])
      : [];

    memoryLiveState = live;
    memoryDailyState = daily;
    return { live, daily, storageMode: 'kv' };
  } catch {
    return {
      live: memoryLiveState,
      daily: memoryDailyState,
      storageMode: 'memory',
    };
  }
}

async function saveStoredHistoryState(
  env: WorkerEnv,
  live: HistoryLiveState,
  daily: RecordedDailySummary[],
  saveDaily: boolean,
): Promise<void> {
  memoryLiveState = live;
  memoryDailyState = daily;

  const kv = env.FINANZAS_HISTORY;
  if (!kv) return;

  await kv.put(KV_LIVE_KEY, JSON.stringify(live));
  if (saveDaily) {
    await kv.put(KV_DAILY_KEY, JSON.stringify(daily));
  }
}

export async function recordMarketHistorySample(
  env: WorkerEnv,
  options: { nowMs?: number } = {},
): Promise<{
  live: HistoryLiveState;
  daily: RecordedDailySummary[];
  storageMode: 'kv' | 'memory';
}> {
  const nowMs = options.nowMs ?? Date.now();
  const [stored, snapshot] = await Promise.all([
    loadStoredHistoryState(env),
    getMarketSnapshot({ capitalArs: 1_000_000, forceRefresh: true, nowMs }),
  ]);

  const sample = buildSampleFromMarketSnapshot(snapshot, nowMs);
  const rolled = appendSampleAndRollup({
    live: stored.live,
    daily: stored.daily,
    sample,
  });

  await saveStoredHistoryState(
    env,
    rolled.live,
    rolled.daily,
    rolled.rolledOverDaily || stored.daily.length === 0,
  );

  return {
    live: rolled.live,
    daily: rolled.daily,
    storageMode: stored.storageMode,
  };
}

export async function getHistoricalSnapshot(
  options: {
    mode?: HistoryMode;
    bankSlug?: string;
    exchangeSlug?: string;
    capitalArs?: number;
    forceRefresh?: boolean;
    nowMs?: number;
    env?: WorkerEnv;
  } = {},
): Promise<HistoricalSnapshot> {
  const nowMs = options.nowMs ?? Date.now();
  const mode = options.mode ?? '24h';
  const capitalArs = Number.isFinite(options.capitalArs)
    ? Math.min(500_000_000, Math.max(1000, Math.round(options.capitalArs!)))
    : 1_000_000;
  const forceRefresh = Boolean(options.forceRefresh);
  const env = options.env ?? ({} as WorkerEnv);

  let state = await loadStoredHistoryState(env);
  const latestSampleMs =
    state.live.intraday.length > 0
      ? state.live.intraday[state.live.intraday.length - 1].epochMs
      : 0;
  const isStale = nowMs - latestSampleMs >= SAMPLE_STALE_INTERVAL_MS;
  const canManualRecord =
    forceRefresh && nowMs - latestSampleMs >= MANUAL_RECORD_COOLDOWN_MS;

  if (state.live.intraday.length === 0 || isStale || canManualRecord) {
    try {
      state = await recordMarketHistorySample(env, { nowMs });
    } catch {
      /* Si falla el upstream momentáneamente, devolvemos las series guardadas sin perder historial. */
    }
  }

  return buildRecordedHistoryAnalysis({
    mode,
    intraday: state.live.intraday,
    dayBufferDateAr: state.live.dayBufferDateAr,
    dayBuffer: state.live.dayBuffer,
    daily: state.daily,
    bankSlug: options.bankSlug,
    exchangeSlug: options.exchangeSlug,
    capitalArs,
    nowMs,
    storageMode: state.storageMode,
  });
}
