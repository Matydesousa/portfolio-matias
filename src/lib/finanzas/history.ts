import type {
  HistoricalPoint,
  HistoricalSummaryStats,
  HistoryMissingLeg,
  HistoryRange,
  PlatformHistoryComparison,
} from './types';

export interface HistorySamplePoint {
  epochMs: number;
  ask: number;
  bid: number | null;
}

interface RangeGridConfig {
  durationMs: number;
  stepMs: number;
  maxToleranceMs: number;
}

const RANGE_GRID: Record<HistoryRange, RangeGridConfig> = {
  '24h': {
    durationMs: 24 * 3600 * 1000,
    stepMs: 3600 * 1000,
    maxToleranceMs: 2 * 3600 * 1000,
  },
  '7d': {
    durationMs: 7 * 24 * 3600 * 1000,
    stepMs: 4 * 3600 * 1000,
    maxToleranceMs: 4 * 3600 * 1000,
  },
  '15d': {
    durationMs: 15 * 24 * 3600 * 1000,
    stepMs: 6 * 3600 * 1000,
    maxToleranceMs: 6 * 3600 * 1000,
  },
  '30d': {
    durationMs: 30 * 24 * 3600 * 1000,
    stepMs: 12 * 3600 * 1000,
    maxToleranceMs: 8 * 3600 * 1000,
  },
};

function findNearestSample(
  sortedSeries: HistorySamplePoint[],
  targetMs: number,
  maxToleranceMs: number,
): HistorySamplePoint | null {
  if (sortedSeries.length === 0) return null;

  let lo = 0;
  let hi = sortedSeries.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedSeries[mid].epochMs < targetMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  let best: HistorySamplePoint | null = null;
  let bestDist = Infinity;

  for (const idx of [lo - 1, lo, lo + 1]) {
    if (idx < 0 || idx >= sortedSeries.length) continue;
    const candidate = sortedSeries[idx];
    const dist = Math.abs(candidate.epochMs - targetMs);
    if (dist <= maxToleranceMs && dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return best;
}

export function sortHistorySeries(
  points: HistorySamplePoint[],
): HistorySamplePoint[] {
  return [...points]
    .filter(
      (p) => Number.isFinite(p.epochMs) && Number.isFinite(p.ask) && p.ask > 0,
    )
    .sort((a, b) => a.epochMs - b.epochMs);
}

export function buildHistoricalAnalysis(params: {
  range: HistoryRange;
  capitalArs: number;
  withdrawFeeUsdt: number;
  currentLocalSpreadRatio: number | null;
  usdOficialSeries: HistorySamplePoint[];
  usdtArsSeries: HistorySamplePoint[];
  usdtUsdSeries: HistorySamplePoint[];
  nowMs?: number;
}): { series: HistoricalPoint[]; stats: HistoricalSummaryStats } {
  const nowMs = params.nowMs ?? Date.now();
  const cfg = RANGE_GRID[params.range];
  const capitalArs = Number.isFinite(params.capitalArs)
    ? Math.max(1000, params.capitalArs)
    : 1_000_000;
  const withdrawFeeUsdt = Math.max(0, params.withdrawFeeUsdt);
  const spreadRatio =
    params.currentLocalSpreadRatio !== null &&
    Number.isFinite(params.currentLocalSpreadRatio) &&
    params.currentLocalSpreadRatio > 0.5 &&
    params.currentLocalSpreadRatio < 1.5
      ? params.currentLocalSpreadRatio
      : null;

  const usdSorted = sortHistorySeries(params.usdOficialSeries);
  const arsSorted = sortHistorySeries(params.usdtArsSeries);
  const usdtUsdSorted = sortHistorySeries(params.usdtUsdSeries);

  const alignedEnd = Math.floor(nowMs / cfg.stepMs) * cfg.stepMs;
  const startMs = alignedEnd - cfg.durationMs;
  const series: HistoricalPoint[] = [];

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

  for (let ts = startMs + cfg.stepMs; ts <= alignedEnd; ts += cfg.stepMs) {
    const usd = findNearestSample(usdSorted, ts, cfg.maxToleranceMs);
    const ars = findNearestSample(arsSorted, ts, cfg.maxToleranceMs);
    const usdtUsd = findNearestSample(usdtUsdSorted, ts, cfg.maxToleranceMs);

    const missingLegs: HistoryMissingLeg[] = [];
    if (!usd) {
      missingLegs.push('usd_oficial');
      missingUsdSlots++;
    }
    if (!ars || !(ars.bid && ars.bid > 0)) {
      missingLegs.push('usdt_ars');
      missingUsdtArsSlots++;
    }
    if (!usdtUsd) {
      missingLegs.push('usdt_usd');
      missingUsdtUsdSlots++;
    }

    const usdAsk = usd?.ask ?? null;
    const usdBid = usd?.bid ?? null;
    const usdtArsBid = ars?.bid && ars.bid > 0 ? ars.bid : null;
    const usdtArsAsk = ars?.ask ?? null;
    const usdtUsdAsk = usdtUsd?.ask ?? null;

    const gapPct =
      usdAsk && usdtArsBid ? ((usdtArsBid - usdAsk) / usdAsk) * 100 : null;
    if (gapPct !== null) {
      gapSum += gapPct;
      gapCount++;
      latestGapPct = gapPct;
    }

    const isContemporaneous =
      usdAsk !== null && usdtArsBid !== null && usdtUsdAsk !== null;

    let profitPct: number | null = null;
    let profitArs: number | null = null;
    let usdtUsdEstimatedLocalAsk: number | null = null;
    let estimatedLocalProfitPct: number | null = null;
    let estimatedLocalProfitArs: number | null = null;

    if (isContemporaneous) {
      const usdAcquired = capitalArs / usdAsk!;
      const usdtGross = usdAcquired / usdtUsdAsk!;
      const usdtNet = Math.max(0, usdtGross - withdrawFeeUsdt);
      const finalArs = usdtNet * usdtArsBid!;
      profitArs = finalArs - capitalArs;
      profitPct = (profitArs / capitalArs) * 100;

      validArbitrageSlots++;
      profitSum += profitPct;
      profitArsSum += profitArs;
      if (profitPct > 0) positiveObservations++;

      if (maxProfitPct === null || profitPct > maxProfitPct) {
        maxProfitPct = profitPct;
        maxProfitAt = new Date(ts).toISOString();
        maxProfitArs = profitArs;
      }
      if (minProfitPct === null || profitPct < minProfitPct) {
        minProfitPct = profitPct;
        minProfitAt = new Date(ts).toISOString();
      }

      if (spreadRatio !== null) {
        usdtUsdEstimatedLocalAsk = usdtUsdAsk! * spreadRatio;
        const estUsdtGross = usdAcquired / usdtUsdEstimatedLocalAsk;
        const estUsdtNet = Math.max(0, estUsdtGross - withdrawFeeUsdt);
        const estFinalArs = estUsdtNet * usdtArsBid!;
        estimatedLocalProfitArs = estFinalArs - capitalArs;
        estimatedLocalProfitPct = (estimatedLocalProfitArs / capitalArs) * 100;
      }
    }

    series.push({
      timestamp: new Date(ts).toISOString(),
      epochMs: ts,
      usdOficialAsk: usdAsk,
      usdOficialBid: usdBid,
      usdtArsBid,
      usdtArsAsk,
      usdtUsdAsk,
      usdtUsdEstimatedLocalAsk,
      gapPct,
      profitPct,
      profitArs,
      estimatedLocalProfitPct,
      estimatedLocalProfitArs,
      isContemporaneous,
      missingLegs,
    });
  }

  const totalSlots = series.length;
  const stats: HistoricalSummaryStats = {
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

  return { series, stats };
}

export function buildPlatformComparisons(params: {
  range: HistoryRange;
  capitalArs: number;
  withdrawFeeUsdt: number;
  currentLocalSpreadRatio: number | null;
  banks: Array<{ slug: string; name: string; series: HistorySamplePoint[] }>;
  exchanges: Array<{
    slug: string;
    name: string;
    series: HistorySamplePoint[];
  }>;
  usdtUsdSeries: HistorySamplePoint[];
  nowMs?: number;
}): PlatformHistoryComparison[] {
  const comparisons: PlatformHistoryComparison[] = [];

  for (const bank of params.banks) {
    for (const exchange of params.exchanges) {
      const { series, stats } = buildHistoricalAnalysis({
        range: params.range,
        capitalArs: params.capitalArs,
        withdrawFeeUsdt: params.withdrawFeeUsdt,
        currentLocalSpreadRatio: params.currentLocalSpreadRatio,
        usdOficialSeries: bank.series,
        usdtArsSeries: exchange.series,
        usdtUsdSeries: params.usdtUsdSeries,
        nowMs: params.nowMs,
      });

      const validUsd = series
        .map((p) => p.usdOficialAsk)
        .filter((v): v is number => v !== null);
      const validArs = series
        .map((p) => p.usdtArsBid)
        .filter((v): v is number => v !== null);

      comparisons.push({
        bankSlug: bank.slug,
        bankName: bank.name,
        exchangeSlug: exchange.slug,
        exchangeName: exchange.name,
        validObservations: stats.validArbitrageSlots,
        coveragePct: stats.coveragePct,
        avgUsdAsk:
          validUsd.length > 0
            ? validUsd.reduce((a, b) => a + b, 0) / validUsd.length
            : null,
        avgUsdtArsBid:
          validArs.length > 0
            ? validArs.reduce((a, b) => a + b, 0) / validArs.length
            : null,
        avgGapPct: stats.avgGapPct,
        avgProfitPct: stats.avgProfitPct,
        maxProfitPct: stats.maxProfitPct,
        positivePct: stats.positivePct,
      });
    }
  }

  comparisons.sort((a, b) => {
    const ap = a.avgProfitPct ?? -999;
    const bp = b.avgProfitPct ?? -999;
    return bp - ap;
  });

  return comparisons;
}
