import { getExchangeMeta } from './platforms';
import type {
  ArbitrageFilterOptions,
  ArbitrageOpportunity,
  CryptoQuote,
  CryptoTransferType,
  MarketHours,
  MarketStatus,
  OfficialUsdQuote,
  UsdTransferCompatibility,
  UsdtFeesMap,
} from './types';

export const STALE_THRESHOLD_SECONDS = 900; // 15 minutos
export const AGING_THRESHOLD_SECONDS = 300; // 5 minutos

const NETWORK_PRIORITY = [
  'POLYGON',
  'ARBITRUM',
  'OPTIMISM',
  'BSC',
  'SOLANA',
  'TON',
  'AVALANCHE',
  'BASE',
  'TRON',
  'ETHEREUM',
];

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function parseMinutes(hhmm: string): number | null {
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function evaluateBuenosAiresMarketStatus(
  is24x7: boolean,
  hours: MarketHours | null,
  nowMs = Date.now(),
): { status: MarketStatus; hoursLabel: string } {
  if (is24x7) {
    return { status: 'open', hoursLabel: '24/7' };
  }

  const openStr = hours?.open ?? '10:00';
  const closeStr = hours?.close ?? '17:00';
  const hoursLabel = `${openStr}–${closeStr} ART`;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(new Date(nowMs));
  const weekdayPart = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const hourPart = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minutePart = Number(
    parts.find((p) => p.type === 'minute')?.value ?? '0',
  );

  const day = WEEKDAY_INDEX[weekdayPart] ?? 0;
  if (day < 1 || day > 5) {
    return { status: 'closed', hoursLabel };
  }

  const openMinutes = parseMinutes(openStr) ?? 600;
  const closeMinutes = parseMinutes(closeStr) ?? 1020;
  const currentMinutes = hourPart * 60 + minutePart;

  const isOpen = currentMinutes >= openMinutes && currentMinutes < closeMinutes;
  return {
    status: isOpen ? 'open' : 'closed',
    hoursLabel,
  };
}

export function bucketVolumeUsdt(rawVolume: number): number {
  const safe = Number.isFinite(rawVolume) ? Math.max(10, rawVolume) : 500;
  const clamped = Math.min(100_000, safe);
  if (clamped <= 1000) return Math.max(10, Math.round(clamped / 50) * 50);
  if (clamped <= 5000) return Math.round(clamped / 100) * 100;
  if (clamped <= 20000) return Math.round(clamped / 250) * 250;
  return Math.round(clamped / 500) * 500;
}

export function resolveUsdTransferCompatibility(
  buyExchange: CryptoQuote,
): UsdTransferCompatibility {
  if (buyExchange.usdDepositMethod === 'cbu_ar') return 'direct';
  if (buyExchange.usdDepositMethod === 'p2p') return 'p2p';
  return 'incompatible';
}

export interface CryptoTransferResolution {
  type: CryptoTransferType;
  network: string | null;
  feeUsdt: number;
  compatible: boolean;
}

export function resolveCryptoTransfer(
  fromSlug: string,
  toSlug: string,
  usdtFees: UsdtFeesMap,
): CryptoTransferResolution {
  const fromKey = fromSlug.toLowerCase();
  const toKey = toSlug.toLowerCase();

  if (fromKey === toKey) {
    return {
      type: 'same_platform',
      network: null,
      feeUsdt: 0,
      compatible: true,
    };
  }

  const fromMeta = getExchangeMeta(fromKey);
  const toMeta = getExchangeMeta(toKey);
  if (
    fromMeta.internalGroup &&
    toMeta.internalGroup &&
    fromMeta.internalGroup === toMeta.internalGroup
  ) {
    return {
      type: 'internal',
      network: 'Interna',
      feeUsdt: 0,
      compatible: true,
    };
  }

  const fromNetworks = usdtFees[fromKey];
  const toNetworks = usdtFees[toKey];

  if (!fromNetworks || !toNetworks) {
    return {
      type: 'incompatible',
      network: null,
      feeUsdt: 0,
      compatible: false,
    };
  }

  const candidates: Array<{ network: string; fee: number; priority: number }> =
    [];

  for (const [networkName, feeData] of Object.entries(fromNetworks)) {
    const normalizedNet = networkName.toUpperCase();
    const targetHasNet = Object.keys(toNetworks).some(
      (n) => n.toUpperCase() === normalizedNet,
    );
    if (!targetHasNet) continue;

    const withdraw = feeData?.withdraw;
    if (
      typeof withdraw !== 'number' ||
      !Number.isFinite(withdraw) ||
      withdraw < 0
    ) {
      continue;
    }

    const priorityIndex = NETWORK_PRIORITY.indexOf(normalizedNet);
    candidates.push({
      network: normalizedNet,
      fee: withdraw,
      priority: priorityIndex === -1 ? 999 : priorityIndex,
    });
  }

  if (candidates.length === 0) {
    return {
      type: 'incompatible',
      network: null,
      feeUsdt: 0,
      compatible: false,
    };
  }

  candidates.sort((a, b) => {
    if (a.fee !== b.fee) return a.fee - b.fee;
    return a.priority - b.priority;
  });

  const best = candidates[0];
  return {
    type: 'onchain',
    network: best.network,
    feeUsdt: best.fee,
    compatible: true,
  };
}

export function computeArbitrageOpportunities(params: {
  officialUsd: OfficialUsdQuote[];
  usdtUsd: CryptoQuote[];
  usdtArs: CryptoQuote[];
  usdtFees: UsdtFeesMap;
  options: ArbitrageFilterOptions;
}): ArbitrageOpportunity[] {
  const { officialUsd, usdtUsd, usdtArs, usdtFees, options } = params;
  const capitalArs = Number.isFinite(options.capitalArs)
    ? Math.max(1000, options.capitalArs)
    : 1_000_000;

  const bankFilter =
    options.selectedBanks !== undefined ? new Set(options.selectedBanks) : null;
  const exchangeFilter =
    options.selectedExchanges !== undefined
      ? new Set(options.selectedExchanges)
      : null;
  const onlyOperableNow = options.onlyOperableNow ?? true;
  const includeP2p = options.includeP2p ?? true;
  const includeIncompatible = options.includeIncompatible ?? false;
  const maxResults = options.maxResults ?? 60;

  const banks = officialUsd.filter(
    (b) =>
      b.ask > 0 &&
      Number.isFinite(b.ask) &&
      (!bankFilter || bankFilter.has(b.slug)),
  );
  const buyers = usdtUsd.filter(
    (q) =>
      q.hasLiquidity &&
      q.totalAsk > 0 &&
      Number.isFinite(q.totalAsk) &&
      (!exchangeFilter || exchangeFilter.has(q.slug)),
  );
  const sellers = usdtArs.filter(
    (q) =>
      q.hasLiquidity &&
      q.totalBid > 0 &&
      Number.isFinite(q.totalBid) &&
      (!exchangeFilter || exchangeFilter.has(q.slug)),
  );

  const results: ArbitrageOpportunity[] = [];

  for (const bank of banks) {
    for (const buy of buyers) {
      const usdCompat = resolveUsdTransferCompatibility(buy);
      if (!includeIncompatible && usdCompat === 'incompatible') continue;

      const isBuyP2p = buy.usdDepositMethod === 'p2p';

      for (const sell of sellers) {
        const isSellP2p = sell.arsWithdrawMethod === 'p2p';
        const isP2pRoute = isBuyP2p || isSellP2p;
        if (!includeP2p && isP2pRoute) continue;

        if (
          !includeIncompatible &&
          sell.arsWithdrawMethod === 'international'
        ) {
          continue;
        }

        const transfer = resolveCryptoTransfer(buy.slug, sell.slug, usdtFees);
        if (!includeIncompatible && !transfer.compatible) continue;

        const hasStaleData = bank.isStale || buy.isStale || sell.isStale;
        const hasClosedMarket = bank.marketStatus === 'closed';
        const isOperable =
          !hasStaleData &&
          !hasClosedMarket &&
          usdCompat !== 'incompatible' &&
          sell.arsWithdrawMethod !== 'international' &&
          transfer.compatible;

        if (onlyOperableNow && (hasStaleData || hasClosedMarket)) {
          continue;
        }

        const usdAcquired = capitalArs / bank.ask;
        // totalAsk en CriptoYa ya contempla las comisiones de compra/depósito de USDT.
        const usdtAcquiredGross = usdAcquired / buy.totalAsk;
        // Solo se descuenta el retiro on-chain si corresponde transferir a otra plataforma.
        const withdrawFeeUsdt = transfer.feeUsdt;
        const usdtNet = Math.max(0, usdtAcquiredGross - withdrawFeeUsdt);
        // totalBid en CriptoYa ya contempla las comisiones de venta/retiro ARS.
        const finalArs = usdtNet * sell.totalBid;

        const additionalCostsArs = withdrawFeeUsdt * sell.totalBid;
        const buyTradingFeeUsdt =
          buy.ask > 0 && buy.totalAsk >= buy.ask
            ? usdAcquired / buy.ask - usdtAcquiredGross
            : 0;
        const sellTradingFeeArs =
          sell.bid > 0 && sell.bid >= sell.totalBid
            ? usdtNet * (sell.bid - sell.totalBid)
            : 0;
        const includedTradingFeesEstArs =
          buyTradingFeeUsdt * sell.totalBid + sellTradingFeeArs;

        const netProfitArs = finalArs - capitalArs;
        const profitPct = (netProfitArs / capitalArs) * 100;

        const warnings: string[] = [];
        if (hasClosedMarket) {
          warnings.push(`Mercado bancario cerrado (${bank.hoursLabel})`);
        }
        if (hasStaleData) {
          warnings.push('Cotización desactualizada (> 15 min)');
        }
        if (usdCompat === 'p2p') {
          warnings.push('Fondeo USD vía P2P');
        } else if (usdCompat === 'incompatible') {
          warnings.push('Sin depósito USD local por CBU');
        }
        if (sell.arsWithdrawMethod === 'p2p') {
          warnings.push('Salida a ARS vía P2P');
        } else if (sell.arsWithdrawMethod === 'international') {
          warnings.push('Sin retiro directo a CBU/CVU en ARS');
        }
        if (!transfer.compatible) {
          warnings.push('Sin red USDT común verificada entre exchanges');
        }
        if (usdtNet === 0 && usdtAcquiredGross > 0) {
          warnings.push('El costo de retiro supera los USDT adquiridos');
        }

        results.push({
          id: `${bank.slug}__${buy.slug}__${sell.slug}`,
          bank,
          buyUsdt: buy,
          sellUsdt: sell,
          capitalArs,
          usdAcquired,
          usdtAcquiredGross,
          withdrawFeeUsdt,
          usdtNet,
          finalArs,
          additionalCostsArs,
          includedTradingFeesEstArs,
          netProfitArs,
          profitPct,
          usdTransferCompatibility: usdCompat,
          cryptoTransferType: transfer.type,
          transferNetwork: transfer.network,
          hasStaleData,
          hasClosedMarket,
          isP2pRoute,
          isOperable,
          warnings,
        });
      }
    }
  }

  results.sort((a, b) => {
    if (a.isOperable !== b.isOperable) {
      return a.isOperable ? -1 : 1;
    }
    if (Math.abs(b.profitPct - a.profitPct) > 1e-9) {
      return b.profitPct - a.profitPct;
    }
    return a.additionalCostsArs - b.additionalCostsArs;
  });

  return results.slice(0, maxResults);
}

export function sortOfficialUsdQuotes(
  quotes: OfficialUsdQuote[],
  byBestPriceOnly = false,
): OfficialUsdQuote[] {
  const rank = (q: OfficialUsdQuote): number => {
    if (!q.isStale && q.marketStatus === 'open') return 0;
    if (!q.isStale && q.marketStatus !== 'open') return 1;
    if (q.isStale && q.marketStatus === 'open') return 2;
    return 3;
  };

  return [...quotes].sort((a, b) => {
    if (!byBestPriceOnly) {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
    }
    if (Math.abs(a.ask - b.ask) > 1e-9) {
      return a.ask - b.ask;
    }
    return a.name.localeCompare(b.name, 'es-AR');
  });
}

export function sortCryptoQuotes(
  quotes: CryptoQuote[],
  market: 'usd' | 'ars',
  byBestPriceOnly = false,
): CryptoQuote[] {
  const priceOf = (q: CryptoQuote): number =>
    market === 'usd' ? q.totalAsk : q.totalBid;
  const isValid = (q: CryptoQuote): boolean => {
    const price = priceOf(q);
    return q.hasLiquidity && Number.isFinite(price) && price > 0;
  };

  return [...quotes].sort((a, b) => {
    const va = isValid(a);
    const vb = isValid(b);
    if (va !== vb) return va ? -1 : 1;

    if (!byBestPriceOnly && a.isStale !== b.isStale) {
      return a.isStale ? 1 : -1;
    }

    if (va && vb) {
      const pa = priceOf(a);
      const pb = priceOf(b);
      if (Math.abs(pa - pb) > 1e-9) {
        return market === 'usd' ? pa - pb : pb - pa;
      }
    }

    return a.name.localeCompare(b.name, 'es-AR');
  });
}
