import type {
  ForecastPoint,
  HistoricalPoint,
  HistoricalSnapshot,
  HistoricalSummaryStats,
  HistoryForecast24h,
  HistoryMissingLeg,
  HistoryMode,
  MarketSnapshot,
  PlatformHistoryComparison,
  RecordedBestRoute,
  RecordedDailyPairSummary,
  RecordedDailyQuoteSummary,
  RecordedDailySummary,
  RecordedMarketSample,
  RecordedQuoteEntry,
} from './types';

export interface HistoryLiveState {
  intraday: RecordedMarketSample[];
  dayBufferDateAr: string | null;
  dayBuffer: RecordedMarketSample[];
  updatedAtMs: number;
}

const MAX_INTRADAY_AGE_MS = 24 * 3600 * 1000;
const MAX_INTRADAY_SAMPLES = 64;
const MAX_DAILY_DAYS = 30;
const MIN_SAMPLE_GAP_MS = 120_000;

const PRIORITY_EXCHANGE_SLUGS = [
  'fiwind',
  'lemoncash',
  'belo',
  'ripio',
  'buenbit',
  'bitso',
  'letsbit',
  'satoshitango',
  'decrypto',
  'tiendacrypto',
  'cocoscrypto',
  'binance',
  'bybit',
  'okx',
];

const PRIORITY_BANK_SLUGS = [
  'brubank-ultra',
  'brubank',
  'banco-nacion',
  'banco-provincia',
  'icbc',
  'uala',
  'cocos-bank',
  'banco-ciudad',
  'banco-supervielle',
  'banco-hipotecario',
];

function computeArbitrageReturnPct(
  bankAsk: number,
  usdtUsdAsk: number,
  usdtArsBid: number,
): number {
  return ((1 / bankAsk / usdtUsdAsk) * usdtArsBid - 1) * 100;
}

export function toBuenosAiresDateKey(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getBuenosAiresHour(epochMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(epochMs));
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '0';
  return Number(hourStr) % 24;
}

export function buildSampleFromMarketSnapshot(
  snapshot: MarketSnapshot,
  nowMs = Date.now(),
): RecordedMarketSample {
  const banks: Record<string, RecordedQuoteEntry> = {};
  for (const bank of snapshot.officialUsd) {
    if (!Number.isFinite(bank.ask) || bank.ask <= 0) continue;
    banks[bank.slug.toLowerCase()] = {
      ask: Number(bank.ask.toFixed(4)),
      bid:
        bank.bid !== null && Number.isFinite(bank.bid) && bank.bid > 0
          ? Number(bank.bid.toFixed(4))
          : null,
      name: bank.name,
    };
  }

  const usdtUsd: Record<string, RecordedQuoteEntry> = {};
  for (const q of snapshot.usdtUsd) {
    if (!q.hasLiquidity || !Number.isFinite(q.totalAsk) || q.totalAsk <= 0) {
      continue;
    }
    usdtUsd[q.slug.toLowerCase()] = {
      ask: Number(q.totalAsk.toFixed(6)),
      bid:
        Number.isFinite(q.totalBid) && q.totalBid > 0
          ? Number(q.totalBid.toFixed(6))
          : null,
      name: q.name,
    };
  }

  const usdtArs: Record<string, RecordedQuoteEntry> = {};
  for (const q of snapshot.usdtArs) {
    if (!q.hasLiquidity || !Number.isFinite(q.totalBid) || q.totalBid <= 0) {
      continue;
    }
    usdtArs[q.slug.toLowerCase()] = {
      ask:
        Number.isFinite(q.totalAsk) && q.totalAsk > 0
          ? Number(q.totalAsk.toFixed(4))
          : Number(q.totalBid.toFixed(4)),
      bid: Number(q.totalBid.toFixed(4)),
      name: q.name,
    };
  }

  const topOpp =
    snapshot.opportunities.find((o) => o.isOperable) ??
    snapshot.opportunities[0] ??
    null;
  const bestRoute: RecordedBestRoute | null = topOpp
    ? {
        bankSlug: topOpp.bank.slug.toLowerCase(),
        bankName: topOpp.bank.name,
        buyUsdtSlug: topOpp.buyUsdt.slug.toLowerCase(),
        buyUsdtName: topOpp.buyUsdt.name,
        sellUsdtSlug: topOpp.sellUsdt.slug.toLowerCase(),
        sellUsdtName: topOpp.sellUsdt.name,
        profitPct: Number(topOpp.profitPct.toFixed(4)),
        profitArs1M: Number(((topOpp.profitPct / 100) * 1_000_000).toFixed(2)),
      }
    : null;

  return {
    epochMs: nowMs,
    dateAr: toBuenosAiresDateKey(nowMs),
    banks,
    usdtUsd,
    usdtArs,
    bestRoute,
  };
}

function summarizeQuoteSeries(
  entries: Array<{ ask: number; bid: number | null; name: string }>,
): RecordedDailyQuoteSummary | null {
  if (entries.length === 0) return null;
  let askSum = 0;
  let minAsk = Infinity;
  let maxAsk = -Infinity;
  let bidSum = 0;
  let bidCount = 0;
  for (const e of entries) {
    askSum += e.ask;
    if (e.ask < minAsk) minAsk = e.ask;
    if (e.ask > maxAsk) maxAsk = e.ask;
    if (e.bid !== null && Number.isFinite(e.bid) && e.bid > 0) {
      bidSum += e.bid;
      bidCount++;
    }
  }
  const last = entries[entries.length - 1];
  return {
    avgAsk: Number((askSum / entries.length).toFixed(6)),
    minAsk: Number(minAsk.toFixed(6)),
    maxAsk: Number(maxAsk.toFixed(6)),
    closeAsk: Number(last.ask.toFixed(6)),
    avgBid: bidCount > 0 ? Number((bidSum / bidCount).toFixed(6)) : null,
    closeBid:
      last.bid !== null && Number.isFinite(last.bid) && last.bid > 0
        ? Number(last.bid.toFixed(6))
        : null,
    name: last.name,
  };
}

export function consolidateDailySummary(
  dateAr: string,
  rawSamples: RecordedMarketSample[],
  isPartialDay = false,
): RecordedDailySummary {
  const samples = [...rawSamples].sort((a, b) => a.epochMs - b.epochMs);
  const bankAcc = new Map<
    string,
    Array<{ ask: number; bid: number | null; name: string }>
  >();
  const usdtUsdAcc = new Map<
    string,
    Array<{ ask: number; bid: number | null; name: string }>
  >();
  const usdtArsAcc = new Map<
    string,
    Array<{ ask: number; bid: number | null; name: string }>
  >();
  const pairAcc = new Map<string, number[]>();

  const bestProfits: number[] = [];
  let bestRouteLabel: string | null = null;
  let bestMaxSeen = -Infinity;

  for (const sample of samples) {
    for (const [slug, q] of Object.entries(sample.banks)) {
      const list = bankAcc.get(slug) ?? [];
      list.push(q);
      bankAcc.set(slug, list);
    }
    for (const [slug, q] of Object.entries(sample.usdtUsd)) {
      const list = usdtUsdAcc.get(slug) ?? [];
      list.push(q);
      usdtUsdAcc.set(slug, list);
    }
    for (const [slug, q] of Object.entries(sample.usdtArs)) {
      const list = usdtArsAcc.get(slug) ?? [];
      list.push(q);
      usdtArsAcc.set(slug, list);
    }

    for (const [bankSlug, bq] of Object.entries(sample.banks)) {
      if (!Number.isFinite(bq.ask) || bq.ask <= 0) continue;
      for (const [exSlug, uq] of Object.entries(sample.usdtUsd)) {
        const aq = sample.usdtArs[exSlug];
        if (!aq || !Number.isFinite(uq.ask) || uq.ask <= 0) continue;
        const arsBid = aq.bid && aq.bid > 0 ? aq.bid : aq.ask;
        if (!Number.isFinite(arsBid) || arsBid <= 0) continue;
        const pct = computeArbitrageReturnPct(bq.ask, uq.ask, arsBid);
        const key = `${bankSlug}|${exSlug}`;
        const list = pairAcc.get(key) ?? [];
        list.push(pct);
        pairAcc.set(key, list);
      }
    }

    if (sample.bestRoute && Number.isFinite(sample.bestRoute.profitPct)) {
      bestProfits.push(sample.bestRoute.profitPct);
      if (sample.bestRoute.profitPct > bestMaxSeen) {
        bestMaxSeen = sample.bestRoute.profitPct;
        bestRouteLabel = `${sample.bestRoute.bankName} → ${sample.bestRoute.buyUsdtName}${
          sample.bestRoute.buyUsdtSlug !== sample.bestRoute.sellUsdtSlug
            ? ` → ${sample.bestRoute.sellUsdtName}`
            : ''
        }`;
      }
    }
  }

  const banks: Record<string, RecordedDailyQuoteSummary> = {};
  for (const [slug, list] of bankAcc.entries()) {
    const sum = summarizeQuoteSeries(list);
    if (sum) banks[slug] = sum;
  }

  const usdtUsd: Record<string, RecordedDailyQuoteSummary> = {};
  for (const [slug, list] of usdtUsdAcc.entries()) {
    const sum = summarizeQuoteSeries(list);
    if (sum) usdtUsd[slug] = sum;
  }

  const usdtArs: Record<string, RecordedDailyQuoteSummary> = {};
  for (const [slug, list] of usdtArsAcc.entries()) {
    const sum = summarizeQuoteSeries(list);
    if (sum) usdtArs[slug] = sum;
  }

  const pairStats: Record<string, RecordedDailyPairSummary> = {};
  for (const [key, vals] of pairAcc.entries()) {
    if (vals.length === 0) continue;
    const sum = vals.reduce((a, b) => a + b, 0);
    const pos = vals.filter((v) => v > 0).length;
    pairStats[key] = {
      avgProfitPct: Number((sum / vals.length).toFixed(4)),
      maxProfitPct: Number(Math.max(...vals).toFixed(4)),
      minProfitPct: Number(Math.min(...vals).toFixed(4)),
      positiveCount: pos,
      totalCount: vals.length,
    };
  }

  const parsedNoon = Date.parse(`${dateAr}T15:00:00.000Z`);
  const fallbackMs =
    samples.length > 0 ? samples[samples.length - 1].epochMs : Date.now();

  return {
    dateAr,
    epochMs: Number.isFinite(parsedNoon) ? parsedNoon : fallbackMs,
    samplesCount: samples.length,
    isPartialDay,
    banks,
    usdtUsd,
    usdtArs,
    pairStats,
    bestRouteAvgProfitPct:
      bestProfits.length > 0
        ? Number(
            (
              bestProfits.reduce((a, b) => a + b, 0) / bestProfits.length
            ).toFixed(4),
          )
        : null,
    bestRouteMaxProfitPct:
      bestProfits.length > 0
        ? Number(Math.max(...bestProfits).toFixed(4))
        : null,
    bestRouteMinProfitPct:
      bestProfits.length > 0
        ? Number(Math.min(...bestProfits).toFixed(4))
        : null,
    bestRoutePositivePct:
      bestProfits.length > 0
        ? Number(
            (
              (bestProfits.filter((p) => p > 0).length / bestProfits.length) *
              100
            ).toFixed(2),
          )
        : null,
    bestRouteLabel,
  };
}

function insertSampleChronological(
  list: RecordedMarketSample[],
  sample: RecordedMarketSample,
): RecordedMarketSample[] {
  const sorted = [...list].sort((a, b) => a.epochMs - b.epochMs);
  const last = sorted[sorted.length - 1];
  if (last && Math.abs(sample.epochMs - last.epochMs) < MIN_SAMPLE_GAP_MS) {
    sorted[sorted.length - 1] = sample;
    return sorted;
  }
  sorted.push(sample);
  return sorted;
}

export function appendSampleAndRollup(params: {
  live: HistoryLiveState;
  daily: RecordedDailySummary[];
  sample: RecordedMarketSample;
}): {
  live: HistoryLiveState;
  daily: RecordedDailySummary[];
  rolledOverDaily: boolean;
} {
  const { live, daily, sample } = params;
  const cutoff = sample.epochMs - MAX_INTRADAY_AGE_MS;
  const nextIntraday = insertSampleChronological(live.intraday, sample)
    .filter((s) => s.epochMs >= cutoff)
    .slice(-MAX_INTRADAY_SAMPLES);

  let nextDaily = [...daily];
  let nextDayBuffer = [...live.dayBuffer];
  let nextDateAr = live.dayBufferDateAr;
  let rolledOverDaily = false;

  if (nextDateAr && nextDateAr !== sample.dateAr && nextDayBuffer.length > 0) {
    const consolidated = consolidateDailySummary(
      nextDateAr,
      nextDayBuffer,
      false,
    );
    const filtered = nextDaily.filter((d) => d.dateAr !== consolidated.dateAr);
    filtered.push(consolidated);
    filtered.sort((a, b) => a.dateAr.localeCompare(b.dateAr));
    nextDaily = filtered.slice(-MAX_DAILY_DAYS);
    nextDayBuffer = [sample];
    nextDateAr = sample.dateAr;
    rolledOverDaily = true;
  } else {
    nextDayBuffer = insertSampleChronological(nextDayBuffer, sample);
    nextDateAr = sample.dateAr;
  }

  return {
    live: {
      intraday: nextIntraday,
      dayBufferDateAr: nextDateAr,
      dayBuffer: nextDayBuffer,
      updatedAtMs: sample.epochMs,
    },
    daily: nextDaily,
    rolledOverDaily,
  };
}

function sortPreferredSlugs<T extends { slug: string; name: string }>(
  items: T[],
  priorityList: string[],
): T[] {
  return [...items].sort((a, b) => {
    const ia = priorityList.indexOf(a.slug);
    const ib = priorityList.indexOf(b.slug);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.name.localeCompare(b.name, 'es-AR');
  });
}

function collectAvailablePlatforms(
  intraday: RecordedMarketSample[],
  daily: RecordedDailySummary[],
): {
  banks: Array<{ slug: string; name: string }>;
  exchanges: Array<{ slug: string; name: string }>;
} {
  const bankMap = new Map<string, string>();
  const usdExMap = new Map<string, string>();
  const arsExMap = new Map<string, string>();

  for (const s of intraday) {
    for (const [slug, q] of Object.entries(s.banks)) {
      bankMap.set(slug, q.name);
    }
    for (const [slug, q] of Object.entries(s.usdtUsd)) {
      usdExMap.set(slug, q.name);
    }
    for (const [slug, q] of Object.entries(s.usdtArs)) {
      arsExMap.set(slug, q.name);
    }
  }

  for (const d of daily) {
    for (const [slug, q] of Object.entries(d.banks)) {
      if (!bankMap.has(slug)) bankMap.set(slug, q.name);
    }
    for (const [slug, q] of Object.entries(d.usdtUsd)) {
      if (!usdExMap.has(slug)) usdExMap.set(slug, q.name);
    }
    for (const [slug, q] of Object.entries(d.usdtArs)) {
      if (!arsExMap.has(slug)) arsExMap.set(slug, q.name);
    }
  }

  const banks = sortPreferredSlugs(
    Array.from(bankMap.entries()).map(([slug, name]) => ({ slug, name })),
    PRIORITY_BANK_SLUGS,
  );
  const exchanges = sortPreferredSlugs(
    Array.from(usdExMap.entries())
      .filter(([slug]) => arsExMap.has(slug))
      .map(([slug, name]) => ({ slug, name })),
    PRIORITY_EXCHANGE_SLUGS,
  );

  return { banks, exchanges };
}

function extractPairPointFromSample(
  sample: RecordedMarketSample,
  bankSlug: string,
  exchangeSlug: string,
  capitalArs: number,
): HistoricalPoint {
  const bq = sample.banks[bankSlug] ?? null;
  const uq = sample.usdtUsd[exchangeSlug] ?? null;
  const aq = sample.usdtArs[exchangeSlug] ?? null;

  const usdAsk = bq && Number.isFinite(bq.ask) && bq.ask > 0 ? bq.ask : null;
  const usdBid =
    bq && bq.bid !== null && Number.isFinite(bq.bid) && bq.bid > 0
      ? bq.bid
      : null;
  const usdtUsdAsk =
    uq && Number.isFinite(uq.ask) && uq.ask > 0 ? uq.ask : null;
  const usdtArsBid =
    aq && aq.bid !== null && Number.isFinite(aq.bid) && aq.bid > 0
      ? aq.bid
      : aq && Number.isFinite(aq.ask) && aq.ask > 0
        ? aq.ask
        : null;
  const usdtArsAsk =
    aq && Number.isFinite(aq.ask) && aq.ask > 0 ? aq.ask : null;

  const missingLegs: HistoryMissingLeg[] = [];
  if (usdAsk === null) missingLegs.push('usd_oficial');
  if (usdtUsdAsk === null) missingLegs.push('usdt_usd');
  if (usdtArsBid === null) missingLegs.push('usdt_ars');

  const isContemporaneous =
    usdAsk !== null && usdtUsdAsk !== null && usdtArsBid !== null;
  const gapPct =
    usdAsk !== null && usdtArsBid !== null
      ? ((usdtArsBid - usdAsk) / usdAsk) * 100
      : null;

  let profitPct: number | null = null;
  let profitArs: number | null = null;
  if (isContemporaneous) {
    profitPct = computeArbitrageReturnPct(usdAsk!, usdtUsdAsk!, usdtArsBid!);
    profitArs = (profitPct / 100) * capitalArs;
  }

  return {
    timestamp: new Date(sample.epochMs).toISOString(),
    epochMs: sample.epochMs,
    dateAr: sample.dateAr,
    usdOficialAsk: usdAsk,
    usdOficialBid: usdBid,
    usdtArsBid,
    usdtArsAsk,
    usdtUsdAsk,
    gapPct,
    profitPct,
    profitArs,
    isContemporaneous,
    missingLegs,
  };
}

function summarizeSeriesStats(
  series: HistoricalPoint[],
): HistoricalSummaryStats {
  let validArbitrageSlots = 0;
  let missingUsdSlots = 0;
  let missingUsdtArsSlots = 0;
  let missingUsdtUsdSlots = 0;
  let profitSum = 0;
  let profitArsSum = 0;
  let maxProfitPct: number | null = null;
  let maxProfitAt: string | null = null;
  let maxProfitArs: number | null = null;
  let minProfitPct: number | null = null;
  let minProfitAt: string | null = null;
  let positiveObservations = 0;
  let gapSum = 0;
  let gapCount = 0;
  let latestGapPct: number | null = null;

  for (const pt of series) {
    if (pt.missingLegs.includes('usd_oficial')) missingUsdSlots++;
    if (pt.missingLegs.includes('usdt_ars')) missingUsdtArsSlots++;
    if (pt.missingLegs.includes('usdt_usd')) missingUsdtUsdSlots++;
    if (pt.gapPct !== null) {
      gapSum += pt.gapPct;
      gapCount++;
      latestGapPct = pt.gapPct;
    }
    if (
      pt.isContemporaneous &&
      pt.profitPct !== null &&
      pt.profitArs !== null
    ) {
      validArbitrageSlots++;
      profitSum += pt.profitPct;
      profitArsSum += pt.profitArs;
      if (pt.profitPct > 0) positiveObservations++;
      if (maxProfitPct === null || pt.profitPct > maxProfitPct) {
        maxProfitPct = pt.profitPct;
        maxProfitAt = pt.timestamp;
        maxProfitArs = pt.profitArs;
      }
      if (minProfitPct === null || pt.profitPct < minProfitPct) {
        minProfitPct = pt.profitPct;
        minProfitAt = pt.timestamp;
      }
    }
  }

  const totalSlots = series.length;
  return {
    totalSlots,
    validArbitrageSlots,
    missingUsdSlots,
    missingUsdtArsSlots,
    missingUsdtUsdSlots,
    coveragePct: totalSlots > 0 ? (validArbitrageSlots / totalSlots) * 100 : 0,
    avgProfitPct:
      validArbitrageSlots > 0 ? profitSum / validArbitrageSlots : null,
    maxProfitPct,
    maxProfitAt,
    minProfitPct,
    minProfitAt,
    positiveObservations,
    positivePct:
      validArbitrageSlots > 0
        ? (positiveObservations / validArbitrageSlots) * 100
        : null,
    avgGapPct: gapCount > 0 ? gapSum / gapCount : null,
    latestGapPct,
    avgProfitArs:
      validArbitrageSlots > 0 ? profitArsSum / validArbitrageSlots : null,
    maxProfitArs,
  };
}

export function buildForecast24h(params: {
  intraday: RecordedMarketSample[];
  daily: RecordedDailySummary[];
  bankSlug: string;
  exchangeSlug: string;
  capitalArs: number;
  nowMs?: number;
}): HistoryForecast24h {
  const nowMs = params.nowMs ?? Date.now();
  const { intraday, daily, bankSlug, exchangeSlug, capitalArs } = params;
  const pairKey = `${bankSlug}|${exchangeSlug}`;

  const intradayPts = intraday
    .map((s) =>
      extractPairPointFromSample(s, bankSlug, exchangeSlug, capitalArs),
    )
    .filter(
      (p): p is HistoricalPoint & { profitPct: number } =>
        p.isContemporaneous && p.profitPct !== null,
    );

  const dailyObs = daily
    .map((d) => ({ day: d, pair: d.pairStats[pairKey] }))
    .filter(
      (x): x is { day: RecordedDailySummary; pair: RecordedDailyPairSummary } =>
        Boolean(x.pair && x.pair.totalCount > 0),
    );

  if (intradayPts.length === 0 && dailyObs.length === 0) {
    return {
      hasEnoughData: false,
      expectedProfitPct: null,
      expectedProfitArs: null,
      lowProfitPct: null,
      highProfitPct: null,
      lowProfitArs: null,
      highProfitArs: null,
      positiveProbabilityPct: null,
      trend: 'stable',
      confidence: 'low',
      samplesUsed: 0,
      daysUsed: 0,
      bestWindowArt: null,
      hourlyPoints: [],
    };
  }

  // Ponderación exponencial en muestras recientes intradiarias
  let recentAvg: number | null = null;
  if (intradayPts.length > 0) {
    let wSum = 0;
    let wValSum = 0;
    const n = intradayPts.length;
    for (let i = 0; i < n; i++) {
      const weight = Math.pow(0.8, n - 1 - i);
      wSum += weight;
      wValSum += weight * intradayPts[i].profitPct;
    }
    recentAvg = wValSum / wSum;
  }

  const dailyAvg =
    dailyObs.length > 0
      ? dailyObs.reduce((acc, x) => acc + x.pair.avgProfitPct, 0) /
        dailyObs.length
      : null;

  const anchorPct =
    recentAvg !== null && dailyAvg !== null
      ? recentAvg * 0.72 + dailyAvg * 0.28
      : (recentAvg ?? dailyAvg ?? 0);

  // Tendencia lineal amortiguada en últimas 24 h
  let slopePerHour = 0;
  if (intradayPts.length >= 3) {
    const t0 = intradayPts[0].epochMs;
    const xs = intradayPts.map((p) => (p.epochMs - t0) / 3_600_000);
    const ys = intradayPts.map((p) => p.profitPct);
    const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
    const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - meanX) * (ys[i] - meanY);
      den += (xs[i] - meanX) * (xs[i] - meanX);
    }
    if (den > 0.25) {
      slopePerHour = Math.max(-0.08, Math.min(0.08, num / den));
    }
  }

  // Dispersión empírica (sigma) combinada
  const allVals: number[] = [
    ...intradayPts.map((p) => p.profitPct),
    ...dailyObs.map((x) => x.pair.avgProfitPct),
  ];
  const meanAll = allVals.reduce((a, b) => a + b, 0) / allVals.length;
  const variance =
    allVals.length > 1
      ? allVals.reduce((acc, v) => acc + (v - meanAll) ** 2, 0) /
        (allVals.length - 1)
      : 0;
  const rawSigma = Math.sqrt(variance);
  const sigma = allVals.length >= 3 ? Math.max(0.18, rawSigma) : 0.35;

  // Probabilidad empírica de ganancia > 0 %
  const intraPosPct =
    intradayPts.length > 0
      ? (intradayPts.filter((p) => p.profitPct > 0).length /
          intradayPts.length) *
        100
      : null;
  const dailyTotalCount = dailyObs.reduce((s, x) => s + x.pair.totalCount, 0);
  const dailyPosCount = dailyObs.reduce((s, x) => s + x.pair.positiveCount, 0);
  const dailyPosPct =
    dailyTotalCount > 0 ? (dailyPosCount / dailyTotalCount) * 100 : null;
  const positiveProbabilityPct =
    intraPosPct !== null && dailyPosPct !== null
      ? Number((intraPosPct * 0.6 + dailyPosPct * 0.4).toFixed(1))
      : Number((intraPosPct ?? dailyPosPct ?? 0).toFixed(1));

  // Mejor franja horaria ART (bloques de 4h)
  const slotMap = new Map<number, number[]>();
  for (const pt of intradayPts) {
    const hour = getBuenosAiresHour(pt.epochMs);
    const block = Math.floor(hour / 4) * 4;
    const arr = slotMap.get(block) ?? [];
    arr.push(pt.profitPct);
    slotMap.set(block, arr);
  }
  let bestWindowArt: HistoryForecast24h['bestWindowArt'] = null;
  for (const [blockStart, vals] of slotMap.entries()) {
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (!bestWindowArt || avg > bestWindowArt.avgProfitPct) {
      const startStr = String(blockStart).padStart(2, '0');
      const endStr = String((blockStart + 4) % 24).padStart(2, '0');
      bestWindowArt = {
        label: `${startStr}:00–${endStr}:00 ART`,
        avgProfitPct: Number(avg.toFixed(2)),
        samples: vals.length,
      };
    }
  }

  // Cotizaciones esperadas (ancladas en últimas reales con reversión suave)
  const latestPt = intradayPts[intradayPts.length - 1] ?? null;
  const latestDaily = dailyObs[dailyObs.length - 1]?.day ?? null;
  const baseUsdAsk =
    latestPt?.usdOficialAsk ?? latestDaily?.banks[bankSlug]?.closeAsk ?? null;
  const meanUsdAsk =
    intradayPts.length > 0
      ? intradayPts.reduce((s, p) => s + (p.usdOficialAsk ?? 0), 0) /
        intradayPts.length
      : baseUsdAsk;

  const baseUsdtUsd =
    latestPt?.usdtUsdAsk ??
    latestDaily?.usdtUsd[exchangeSlug]?.closeAsk ??
    null;
  const meanUsdtUsd =
    intradayPts.length > 0
      ? intradayPts.reduce((s, p) => s + (p.usdtUsdAsk ?? 0), 0) /
        intradayPts.length
      : baseUsdtUsd;

  const baseUsdtArs =
    latestPt?.usdtArsBid ??
    latestDaily?.usdtArs[exchangeSlug]?.closeBid ??
    null;
  const meanUsdtArs =
    intradayPts.length > 0
      ? intradayPts.reduce((s, p) => s + (p.usdtArsBid ?? 0), 0) /
        intradayPts.length
      : baseUsdtArs;

  const hourlyPoints: ForecastPoint[] = [];
  for (const offsetHours of [4, 8, 12, 16, 20, 24]) {
    const epochMs = nowMs + offsetHours * 3_600_000;
    const dampedSlope =
      slopePerHour * offsetHours * Math.exp(-offsetHours / 18);
    const expectedProfitPct = Number((anchorPct + dampedSlope).toFixed(3));
    const bandHalf = sigma * (0.85 + 0.015 * offsetHours);
    const lowProfitPct = Number((expectedProfitPct - bandHalf).toFixed(3));
    const highProfitPct = Number((expectedProfitPct + bandHalf).toFixed(3));

    const revertW = 1 - Math.exp(-offsetHours / 16);
    const expectedUsdAsk =
      baseUsdAsk !== null && meanUsdAsk !== null
        ? Number((baseUsdAsk * (1 - revertW) + meanUsdAsk * revertW).toFixed(2))
        : null;
    const expectedUsdtUsdAsk =
      baseUsdtUsd !== null && meanUsdtUsd !== null
        ? Number(
            (baseUsdtUsd * (1 - revertW) + meanUsdtUsd * revertW).toFixed(4),
          )
        : null;
    const expectedUsdtArsBid =
      baseUsdtArs !== null && meanUsdtArs !== null
        ? Number(
            (baseUsdtArs * (1 - revertW) + meanUsdtArs * revertW).toFixed(2),
          )
        : null;

    hourlyPoints.push({
      epochMs,
      timestamp: new Date(epochMs).toISOString(),
      offsetHours,
      expectedProfitPct,
      lowProfitPct,
      highProfitPct,
      expectedProfitArs: Number(
        ((expectedProfitPct / 100) * capitalArs).toFixed(2),
      ),
      lowProfitArs: Number(((lowProfitPct / 100) * capitalArs).toFixed(2)),
      highProfitArs: Number(((highProfitPct / 100) * capitalArs).toFixed(2)),
      expectedUsdAsk,
      expectedUsdtUsdAsk,
      expectedUsdtArsBid,
    });
  }

  const avgExpectedPct =
    hourlyPoints.reduce((s, p) => s + p.expectedProfitPct, 0) /
    hourlyPoints.length;
  const endLowPct = hourlyPoints[hourlyPoints.length - 1].lowProfitPct;
  const endHighPct = hourlyPoints[hourlyPoints.length - 1].highProfitPct;

  const projectedShift24h =
    hourlyPoints[hourlyPoints.length - 1].expectedProfitPct - anchorPct;
  const trend: HistoryForecast24h['trend'] =
    projectedShift24h > 0.1
      ? 'rising'
      : projectedShift24h < -0.1
        ? 'falling'
        : 'stable';

  const daysUsed = dailyObs.length;
  const samplesUsed = intradayPts.length;
  const confidence: HistoryForecast24h['confidence'] =
    daysUsed >= 7
      ? 'high'
      : samplesUsed >= 6 || daysUsed >= 2
        ? 'medium'
        : 'low';

  return {
    hasEnoughData: true,
    expectedProfitPct: Number(avgExpectedPct.toFixed(3)),
    expectedProfitArs: Number(((avgExpectedPct / 100) * capitalArs).toFixed(2)),
    lowProfitPct: endLowPct,
    highProfitPct: endHighPct,
    lowProfitArs: Number(((endLowPct / 100) * capitalArs).toFixed(2)),
    highProfitArs: Number(((endHighPct / 100) * capitalArs).toFixed(2)),
    positiveProbabilityPct,
    trend,
    confidence,
    samplesUsed,
    daysUsed,
    bestWindowArt,
    hourlyPoints,
  };
}

export function buildRecordedHistoryAnalysis(params: {
  mode: HistoryMode;
  intraday: RecordedMarketSample[];
  dayBufferDateAr: string | null;
  dayBuffer: RecordedMarketSample[];
  daily: RecordedDailySummary[];
  bankSlug?: string;
  exchangeSlug?: string;
  capitalArs?: number;
  nowMs?: number;
  storageMode: 'kv' | 'memory';
}): HistoricalSnapshot {
  const nowMs = params.nowMs ?? Date.now();
  const capitalArs = Number.isFinite(params.capitalArs)
    ? Math.max(1000, params.capitalArs!)
    : 1_000_000;

  const intradaySorted = [...params.intraday]
    .filter((s) => s.epochMs >= nowMs - MAX_INTRADAY_AGE_MS)
    .sort((a, b) => a.epochMs - b.epochMs);

  let effectiveDaily = [...params.daily].sort((a, b) =>
    a.dateAr.localeCompare(b.dateAr),
  );
  if (params.dayBufferDateAr && params.dayBuffer.length > 0) {
    const partial = consolidateDailySummary(
      params.dayBufferDateAr,
      params.dayBuffer,
      true,
    );
    effectiveDaily = effectiveDaily.filter((d) => d.dateAr !== partial.dateAr);
    effectiveDaily.push(partial);
    effectiveDaily.sort((a, b) => a.dateAr.localeCompare(b.dateAr));
  }
  effectiveDaily = effectiveDaily.slice(-MAX_DAILY_DAYS);

  const { banks: availableBanks, exchanges: availableExchanges } =
    collectAvailablePlatforms(intradaySorted, effectiveDaily);

  const requestedBank = params.bankSlug?.toLowerCase() ?? '';
  const requestedExchange = params.exchangeSlug?.toLowerCase() ?? '';
  const selectedBank =
    availableBanks.find((b) => b.slug === requestedBank)?.slug ??
    availableBanks[0]?.slug ??
    'brubank-ultra';
  const selectedExchange =
    availableExchanges.find((e) => e.slug === requestedExchange)?.slug ??
    availableExchanges[0]?.slug ??
    'fiwind';

  const daily24hSeries = intradaySorted.map((s) =>
    extractPairPointFromSample(s, selectedBank, selectedExchange, capitalArs),
  );
  const daily24hStats = summarizeSeriesStats(daily24hSeries);

  const pairKey = `${selectedBank}|${selectedExchange}`;
  const monthly30dSeries: HistoricalPoint[] = effectiveDaily.map((d) => {
    const bq = d.banks[selectedBank] ?? null;
    const uq = d.usdtUsd[selectedExchange] ?? null;
    const aq = d.usdtArs[selectedExchange] ?? null;
    const ps = d.pairStats[pairKey] ?? null;

    const usdAsk = bq?.avgAsk ?? null;
    const usdtUsdAsk = uq?.avgAsk ?? null;
    const usdtArsBid = aq?.avgBid ?? aq?.avgAsk ?? null;
    const missingLegs: HistoryMissingLeg[] = [];
    if (usdAsk === null) missingLegs.push('usd_oficial');
    if (usdtUsdAsk === null) missingLegs.push('usdt_usd');
    if (usdtArsBid === null) missingLegs.push('usdt_ars');

    const gapPct =
      usdAsk !== null && usdtArsBid !== null
        ? ((usdtArsBid - usdAsk) / usdAsk) * 100
        : null;
    const profitPct = ps ? ps.avgProfitPct : null;
    const profitArs =
      profitPct !== null ? (profitPct / 100) * capitalArs : null;

    return {
      timestamp: new Date(d.epochMs).toISOString(),
      epochMs: d.epochMs,
      dateAr: d.dateAr,
      isPartialDay: d.isPartialDay,
      usdOficialAsk: usdAsk,
      usdOficialBid: bq?.avgBid ?? null,
      usdtArsBid,
      usdtArsAsk: aq?.avgAsk ?? null,
      usdtUsdAsk,
      gapPct,
      profitPct,
      profitArs,
      isContemporaneous: ps !== null && missingLegs.length === 0,
      missingLegs,
    };
  });

  // Estadísticas exactas ponderadas por días reales cerrados/parciales
  const monthly30dStats = summarizeSeriesStats(monthly30dSeries);
  let monthlyPosTotal = 0;
  let monthlySamplesTotal = 0;
  let monthlyExactMaxPct: number | null = null;
  let monthlyExactMaxAt: string | null = null;
  let monthlyExactMinPct: number | null = null;
  let monthlyExactMinAt: string | null = null;
  for (const d of effectiveDaily) {
    const ps = d.pairStats[pairKey];
    if (!ps || ps.totalCount === 0) continue;
    monthlyPosTotal += ps.positiveCount;
    monthlySamplesTotal += ps.totalCount;
    if (monthlyExactMaxPct === null || ps.maxProfitPct > monthlyExactMaxPct) {
      monthlyExactMaxPct = ps.maxProfitPct;
      monthlyExactMaxAt = new Date(d.epochMs).toISOString();
    }
    if (monthlyExactMinPct === null || ps.minProfitPct < monthlyExactMinPct) {
      monthlyExactMinPct = ps.minProfitPct;
      monthlyExactMinAt = new Date(d.epochMs).toISOString();
    }
  }
  if (monthlySamplesTotal > 0) {
    monthly30dStats.positivePct = Number(
      ((monthlyPosTotal / monthlySamplesTotal) * 100).toFixed(1),
    );
    monthly30dStats.positiveObservations = monthlyPosTotal;
    monthly30dStats.maxProfitPct = monthlyExactMaxPct;
    monthly30dStats.maxProfitAt = monthlyExactMaxAt;
    monthly30dStats.maxProfitArs =
      monthlyExactMaxPct !== null
        ? (monthlyExactMaxPct / 100) * capitalArs
        : null;
    monthly30dStats.minProfitPct = monthlyExactMinPct;
    monthly30dStats.minProfitAt = monthlyExactMinAt;
  }

  const forecast = buildForecast24h({
    intraday: intradaySorted,
    daily: effectiveDaily,
    bankSlug: selectedBank,
    exchangeSlug: selectedExchange,
    capitalArs,
    nowMs,
  });

  const activeSeries =
    params.mode === '30d' ? monthly30dSeries : daily24hSeries;
  const activeStats = params.mode === '30d' ? monthly30dStats : daily24hStats;

  // Comparación de pares en la ventana activa
  const comparisons: PlatformHistoryComparison[] = [];
  for (const bank of availableBanks) {
    for (const ex of availableExchanges) {
      if (params.mode === '30d') {
        const key = `${bank.slug}|${ex.slug}`;
        const validDays = effectiveDaily
          .map((d) => ({
            d,
            ps: d.pairStats[key],
            bq: d.banks[bank.slug],
            uq: d.usdtUsd[ex.slug],
            aq: d.usdtArs[ex.slug],
          }))
          .filter((x) => Boolean(x.ps && x.bq && x.uq && x.aq));
        if (validDays.length === 0) continue;

        const avgUsdAsk =
          validDays.reduce((s, x) => s + x.bq.avgAsk, 0) / validDays.length;
        const avgUsdtUsdAsk =
          validDays.reduce((s, x) => s + x.uq.avgAsk, 0) / validDays.length;
        const avgUsdtArsBid =
          validDays.reduce((s, x) => s + (x.aq.avgBid ?? x.aq.avgAsk), 0) /
          validDays.length;
        const avgGapPct = ((avgUsdtArsBid - avgUsdAsk) / avgUsdAsk) * 100;
        const avgProfitPct =
          validDays.reduce((s, x) => s + x.ps.avgProfitPct, 0) /
          validDays.length;
        const maxProfitPct = Math.max(
          ...validDays.map((x) => x.ps.maxProfitPct),
        );
        const pos = validDays.reduce((s, x) => s + x.ps.positiveCount, 0);
        const tot = validDays.reduce((s, x) => s + x.ps.totalCount, 0);

        comparisons.push({
          bankSlug: bank.slug,
          bankName: bank.name,
          exchangeSlug: ex.slug,
          exchangeName: ex.name,
          validObservations: validDays.length,
          coveragePct:
            effectiveDaily.length > 0
              ? (validDays.length / effectiveDaily.length) * 100
              : 0,
          avgUsdAsk,
          avgUsdtUsdAsk,
          avgUsdtArsBid,
          avgGapPct,
          avgProfitPct,
          maxProfitPct,
          positivePct: tot > 0 ? (pos / tot) * 100 : null,
        });
      } else {
        const pts = intradaySorted.map((s) =>
          extractPairPointFromSample(s, bank.slug, ex.slug, capitalArs),
        );
        const st = summarizeSeriesStats(pts);
        if (st.validArbitrageSlots === 0) continue;
        const validPts = pts.filter((p) => p.isContemporaneous);
        const avgUsdAsk =
          validPts.reduce((s, p) => s + (p.usdOficialAsk ?? 0), 0) /
          validPts.length;
        const avgUsdtUsdAsk =
          validPts.reduce((s, p) => s + (p.usdtUsdAsk ?? 0), 0) /
          validPts.length;
        const avgUsdtArsBid =
          validPts.reduce((s, p) => s + (p.usdtArsBid ?? 0), 0) /
          validPts.length;

        comparisons.push({
          bankSlug: bank.slug,
          bankName: bank.name,
          exchangeSlug: ex.slug,
          exchangeName: ex.name,
          validObservations: st.validArbitrageSlots,
          coveragePct: st.coveragePct,
          avgUsdAsk,
          avgUsdtUsdAsk,
          avgUsdtArsBid,
          avgGapPct: st.avgGapPct,
          avgProfitPct: st.avgProfitPct,
          maxProfitPct: st.maxProfitPct,
          positivePct: st.positivePct,
        });
      }
    }
  }

  comparisons.sort(
    (a, b) => (b.avgProfitPct ?? -999) - (a.avgProfitPct ?? -999),
  );

  const lastSampleMs =
    intradaySorted.length > 0
      ? intradaySorted[intradaySorted.length - 1].epochMs
      : null;

  return {
    fetchedAt: new Date(nowMs).toISOString(),
    mode: params.mode,
    capitalArs,
    selectedBank,
    selectedExchange,
    collectionStatus: {
      intradaySamplesCount: intradaySorted.length,
      completedDaysCount: params.daily.length,
      totalDaysCount: effectiveDaily.length,
      targetDays: 30,
      lastSampleAt:
        lastSampleMs !== null ? new Date(lastSampleMs).toISOString() : null,
      storageMode: params.storageMode,
    },
    overview: {
      daily24h: {
        avgProfitPct: daily24hStats.avgProfitPct,
        avgProfitArs: daily24hStats.avgProfitArs,
        maxProfitPct: daily24hStats.maxProfitPct,
        positivePct: daily24hStats.positivePct,
        observations: daily24hStats.validArbitrageSlots,
      },
      monthly30d: {
        avgProfitPct: monthly30dStats.avgProfitPct,
        avgProfitArs: monthly30dStats.avgProfitArs,
        maxProfitPct: monthly30dStats.maxProfitPct,
        positivePct: monthly30dStats.positivePct,
        observations: effectiveDaily.length,
      },
      forecast24h: {
        expectedProfitPct: forecast.expectedProfitPct,
        expectedProfitArs: forecast.expectedProfitArs,
        lowProfitPct: forecast.lowProfitPct,
        highProfitPct: forecast.highProfitPct,
        positiveProbabilityPct: forecast.positiveProbabilityPct,
        trend: forecast.trend,
        confidence: forecast.confidence,
      },
    },
    availableBanks,
    availableExchanges,
    series: activeSeries,
    stats: activeStats,
    forecast,
    comparisons: comparisons.slice(0, 20),
  };
}
