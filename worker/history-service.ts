import {
  buildHistoricalAnalysis,
  buildPlatformComparisons,
  type HistorySamplePoint,
} from '../src/lib/finanzas/history';
import type {
  HistoricalSnapshot,
  HistoryRange,
  SourceHealth,
} from '../src/lib/finanzas/types';
import { getDefaultCache } from './env';
import { getMarketSnapshot } from './market-service';

const HISTORY_TTL_MS = 15 * 60 * 1000; // 15 minutos
const HISTORY_STALE_MAX_MS = 6 * 60 * 60 * 1000;
const MANUAL_REFRESH_COOLDOWN_MS = 15_000;
const UPSTREAM_TIMEOUT_MS = 9_000;

export const HISTORY_BANKS = [
  { slug: 'brubank-ultra', name: 'Brubank' },
  { slug: 'banco-nacion', name: 'Banco Nación' },
  { slug: 'icbc', name: 'ICBC' },
  { slug: 'uala', name: 'Ualá' },
];

export const HISTORY_EXCHANGES = [
  { slug: 'fiwind-cripto', name: 'Fiwind', source: 'comparadolar' as const },
  { slug: 'belo', name: 'Belo', source: 'comparadolar' as const },
  { slug: 'lemoncash', name: 'Lemon Cash', source: 'comparadolar' as const },
  { slug: 'binance', name: 'Binance (Spot)', source: 'binance' as const },
];

interface SeriesCacheEntry {
  points: HistorySamplePoint[];
  fetchedAtMs: number;
  expiresAtMs: number;
}

const seriesCache = new Map<string, SeriesCacheEntry>();

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'portfolio-finanzas-worker/1.0',
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} (${url})`);
  }
  return response.json();
}

function parseComparaDolarHistory(raw: unknown): HistorySamplePoint[] {
  if (!Array.isArray(raw)) {
    throw new Error('Formato inesperado de histórico ComparaDólar');
  }
  const points: HistorySamplePoint[] = [];
  for (const item of raw as Array<{
    ask?: unknown;
    totalAsk?: unknown;
    bid?: unknown;
    totalBid?: unknown;
    timestamp?: unknown;
  }>) {
    if (typeof item?.timestamp !== 'string') continue;
    const epochMs = Date.parse(item.timestamp);
    const ask = Number(item.totalAsk ?? item.ask);
    const rawBid = Number(item.totalBid ?? item.bid);
    if (!Number.isFinite(epochMs) || !Number.isFinite(ask) || ask <= 0) {
      continue;
    }
    points.push({
      epochMs,
      ask,
      bid: Number.isFinite(rawBid) && rawBid > 0 ? rawBid : null,
    });
  }
  return points;
}

function parseBinanceKlines(raw: unknown): HistorySamplePoint[] {
  if (!Array.isArray(raw)) {
    throw new Error('Formato inesperado de klines Binance');
  }
  const points: HistorySamplePoint[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const epochMs = Number(row[0]);
    const close = Number(row[4]);
    if (!Number.isFinite(epochMs) || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    // En libro spot de alta liquidez usamos el precio de cierre como referencia de mercado.
    points.push({
      epochMs,
      ask: close,
      bid: close,
    });
  }
  return points;
}

function parseKrakenOhlc(raw: unknown): HistorySamplePoint[] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Formato inesperado de Kraken OHLC');
  }
  const result = (raw as { result?: unknown }).result;
  if (typeof result !== 'object' || result === null) {
    throw new Error('Kraken OHLC sin result');
  }
  const pairRows = Object.entries(result as Record<string, unknown>).find(
    ([key]) => key !== 'last',
  )?.[1];
  if (!Array.isArray(pairRows)) {
    throw new Error('Kraken OHLC sin serie');
  }
  const points: HistorySamplePoint[] = [];
  for (const row of pairRows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const epochMs = Number(row[0]) * 1000;
    const close = Number(row[4]);
    if (!Number.isFinite(epochMs) || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    points.push({ epochMs, ask: close, bid: close });
  }
  return points;
}

function parseCoinbaseCandles(raw: unknown): HistorySamplePoint[] {
  if (!Array.isArray(raw)) {
    throw new Error('Formato inesperado de Coinbase candles');
  }
  const points: HistorySamplePoint[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const epochMs = Number(row[0]) * 1000;
    const close = Number(row[4]);
    if (!Number.isFinite(epochMs) || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    points.push({ epochMs, ask: close, bid: close });
  }
  return points;
}

async function fetchSeriesWithCache(params: {
  key: string;
  forceRefresh: boolean;
  nowMs: number;
  fetcher: () => Promise<HistorySamplePoint[]>;
}): Promise<{ points: HistorySamplePoint[]; health: SourceHealth }> {
  const { key, forceRefresh, nowMs, fetcher } = params;
  let existing = seriesCache.get(key);

  const cache = getDefaultCache();
  const cacheUrl = `https://internal.cache/finanzas/history-v1/${encodeURIComponent(key)}`;

  if (!existing && cache) {
    try {
      const matched = await cache.match(cacheUrl);
      if (matched) {
        const parsed = (await matched.json()) as SeriesCacheEntry;
        if (parsed && Array.isArray(parsed.points)) {
          existing = parsed;
          seriesCache.set(key, parsed);
        }
      }
    } catch {
      /* Cache API opcional. */
    }
  }

  if (existing) {
    const isFresh = existing.expiresAtMs > nowMs;
    const withinCooldown =
      nowMs - existing.fetchedAtMs < MANUAL_REFRESH_COOLDOWN_MS;
    if (isFresh && (!forceRefresh || withinCooldown)) {
      return {
        points: existing.points,
        health: {
          ok: true,
          status: 'cached',
          updatedAt: new Date(existing.fetchedAtMs).toISOString(),
        },
      };
    }
  }

  try {
    const points = await fetcher();
    const entry: SeriesCacheEntry = {
      points,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + HISTORY_TTL_MS,
    };
    seriesCache.set(key, entry);
    if (cache) {
      try {
        await cache.put(
          cacheUrl,
          new Response(JSON.stringify(entry), {
            headers: {
              'content-type': 'application/json',
              'cache-control': `max-age=${Math.ceil(HISTORY_TTL_MS / 1000)}`,
            },
          }),
        );
      } catch {
        /* Ignorar fallos no críticos de Cache API. */
      }
    }
    return {
      points,
      health: {
        ok: true,
        status: 'live',
        updatedAt: new Date(nowMs).toISOString(),
      },
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Error consultando histórico';
    if (existing && nowMs - existing.fetchedAtMs <= HISTORY_STALE_MAX_MS) {
      return {
        points: existing.points,
        health: {
          ok: true,
          status: 'stale-fallback',
          updatedAt: new Date(existing.fetchedAtMs).toISOString(),
          message,
        },
      };
    }
    return {
      points: [],
      health: { ok: false, status: 'error', updatedAt: null, message },
    };
  }
}

export function normalizeHistoryRange(raw: string | null): HistoryRange {
  if (raw === '24h' || raw === '7d' || raw === '15d' || raw === '30d') {
    return raw;
  }
  return '30d';
}

export async function getHistoricalSnapshot(
  options: {
    range?: HistoryRange;
    bankSlug?: string;
    exchangeSlug?: string;
    capitalArs?: number;
    forceRefresh?: boolean;
    nowMs?: number;
  } = {},
): Promise<HistoricalSnapshot> {
  const nowMs = options.nowMs ?? Date.now();
  const range = options.range ?? '30d';
  const capitalArs = Number.isFinite(options.capitalArs)
    ? Math.min(500_000_000, Math.max(1000, Math.round(options.capitalArs!)))
    : 1_000_000;
  const forceRefresh = Boolean(options.forceRefresh);

  const bankEntry =
    HISTORY_BANKS.find((b) => b.slug === options.bankSlug) ?? HISTORY_BANKS[0];
  const exchangeEntry =
    HISTORY_EXCHANGES.find((e) => e.slug === options.exchangeSlug) ??
    HISTORY_EXCHANGES[0];

  const bankPromises = HISTORY_BANKS.map((b) =>
    fetchSeriesWithCache({
      key: `usd-${b.slug}`,
      forceRefresh,
      nowMs,
      fetcher: async () =>
        parseComparaDolarHistory(
          await fetchJson(
            `https://api.comparadolar.ar/usd/providers/${b.slug}/history`,
          ),
        ),
    }).then((res) => ({ ...b, res })),
  );

  const exchangePromises = HISTORY_EXCHANGES.map((ex) =>
    fetchSeriesWithCache({
      key: `usdt-ars-${ex.slug}`,
      forceRefresh,
      nowMs,
      fetcher: async () => {
        if (ex.source === 'binance') {
          return parseBinanceKlines(
            await fetchJson(
              'https://data-api.binance.vision/api/v3/klines?symbol=USDTARS&interval=1h&limit=720',
            ),
          );
        }
        return parseComparaDolarHistory(
          await fetchJson(
            `https://api.comparadolar.ar/usdt/providers/${ex.slug}/history`,
          ),
        );
      },
    }).then((res) => ({ ...ex, res })),
  );

  const usdtUsdPromise = (async () => {
    const kraken = await fetchSeriesWithCache({
      key: 'usdt-usd-kraken',
      forceRefresh,
      nowMs,
      fetcher: async () =>
        parseKrakenOhlc(
          await fetchJson(
            'https://api.kraken.com/0/public/OHLC?pair=USDTUSD&interval=60',
          ),
        ),
    });
    if (kraken.points.length > 0) {
      return { source: 'kraken' as const, ...kraken };
    }
    const coinbase = await fetchSeriesWithCache({
      key: 'usdt-usd-coinbase',
      forceRefresh,
      nowMs,
      fetcher: async () =>
        parseCoinbaseCandles(
          await fetchJson(
            'https://api.exchange.coinbase.com/products/USDT-USD/candles?granularity=3600',
          ),
        ),
    });
    if (coinbase.points.length > 0) {
      return { source: 'coinbase' as const, ...coinbase };
    }
    return { source: 'none' as const, points: [], health: kraken.health };
  })();

  const [bankResults, exchangeResults, usdtUsdResult, currentMarket] =
    await Promise.all([
      Promise.all(bankPromises),
      Promise.all(exchangePromises),
      usdtUsdPromise,
      getMarketSnapshot({ capitalArs, forceRefresh: false, nowMs }).catch(
        () => null,
      ),
    ]);

  const selectedBankData =
    bankResults.find((b) => b.slug === bankEntry.slug) ?? bankResults[0];
  const selectedExchangeData =
    exchangeResults.find((e) => e.slug === exchangeEntry.slug) ??
    exchangeResults[0];

  // Calcular spread local actual de USDT/USD (ej. Fiwind/Lemon CriptoYa vs paridad internacional)
  let currentLocalSpreadRatio: number | null = null;
  if (currentMarket && usdtUsdResult.points.length > 0) {
    const localSlug = exchangeEntry.slug.replace('-cripto', '');
    const localQuote =
      currentMarket.usdtUsd.find(
        (q) => q.slug === localSlug && q.hasLiquidity && q.totalAsk > 0,
      ) ??
      currentMarket.usdtUsd.find(
        (q) =>
          q.usdDepositMethod === 'cbu_ar' && q.hasLiquidity && q.totalAsk > 0,
      );
    const latestIntl =
      usdtUsdResult.points[usdtUsdResult.points.length - 1]?.ask;
    if (localQuote && latestIntl && latestIntl > 0) {
      currentLocalSpreadRatio = localQuote.totalAsk / latestIntl;
    }
  }

  // Comisión de retiro si aplica (0 si mismo exchange local)
  const withdrawFeeUsdt = 0;

  const { series, stats } = buildHistoricalAnalysis({
    range,
    capitalArs,
    withdrawFeeUsdt,
    currentLocalSpreadRatio,
    usdOficialSeries: selectedBankData.res.points,
    usdtArsSeries: selectedExchangeData.res.points,
    usdtUsdSeries: usdtUsdResult.points,
    nowMs,
  });

  const comparisons = buildPlatformComparisons({
    range,
    capitalArs,
    withdrawFeeUsdt,
    currentLocalSpreadRatio,
    banks: bankResults.map((b) => ({
      slug: b.slug,
      name: b.name,
      series: b.res.points,
    })),
    exchanges: exchangeResults.map((e) => ({
      slug: e.slug,
      name: e.name,
      series: e.res.points,
    })),
    usdtUsdSeries: usdtUsdResult.points,
    nowMs,
  });

  const usdtUsdMethodologyNoteEs =
    usdtUsdResult.source === 'kraken'
      ? 'Serie histórica USDT/USD obtenida de Kraken OHLC público (1h). Al no existir histórico público abierto del par USDT/USD de exchanges locales argentinos, la curva base usa el mercado internacional real y permite opcionalmente proyectar el spread local actual como estimación.'
      : usdtUsdResult.source === 'coinbase'
        ? 'Serie histórica USDT/USD obtenida de Coinbase Exchange público (1h). Se utiliza como referencia internacional ante ausencia de histórico abierto local de USDT/USD.'
        : 'Sin serie histórica disponible para USDT/USD en este momento; no se estima arbitraje histórico sin datos contemporáneos.';

  const usdtUsdMethodologyNoteEn =
    usdtUsdResult.source === 'kraken'
      ? 'USDT/USD historical series from Kraken public OHLC (1h). Because Argentine local exchanges do not expose open USDT/USD historical endpoints, the baseline uses real international market quotes, with an optional toggle to apply today’s local spread as a clearly marked estimate.'
      : usdtUsdResult.source === 'coinbase'
        ? 'USDT/USD historical series from Coinbase Exchange public candles (1h), used as international reference where no open local USDT/USD history exists.'
        : 'No USDT/USD historical series currently available; historical arbitrage is omitted without contemporaneous data.';

  return {
    fetchedAt: new Date(nowMs).toISOString(),
    range,
    capitalArs,
    selectedBank: selectedBankData.slug,
    selectedExchange: selectedExchangeData.slug,
    usdtUsdSource: usdtUsdResult.source,
    usdtUsdMethodologyNoteEs,
    usdtUsdMethodologyNoteEn,
    currentLocalSpreadRatio,
    withdrawFeeUsdt,
    availableBanks: HISTORY_BANKS,
    availableExchanges: HISTORY_EXCHANGES,
    series,
    stats,
    comparisons,
    sources: {
      usdOficialHistory: selectedBankData.res.health,
      usdtArsHistory: selectedExchangeData.res.health,
      usdtUsdHistory: usdtUsdResult.health,
    },
  };
}
