export type MarketStatus = 'open' | 'closed';

export type UsdTransferCompatibility = 'direct' | 'p2p' | 'incompatible';

export type CryptoTransferType =
  'same_platform' | 'internal' | 'onchain' | 'incompatible';

export type UsdDepositMethod = 'cbu_ar' | 'p2p' | 'international';

export type ArsWithdrawMethod = 'cvu_cbu' | 'p2p' | 'international';

export interface MarketHours {
  open: string;
  close: string;
}

export interface OfficialUsdQuote {
  slug: string;
  name: string;
  ask: number;
  bid: number | null;
  isBank: boolean;
  is24x7: boolean;
  hours: MarketHours | null;
  hoursLabel: string;
  marketStatus: MarketStatus;
  lastSeenAt: string | null;
  ageSeconds: number | null;
  isStale: boolean;
  url: string | null;
}

export interface CryptoQuote {
  slug: string;
  name: string;
  ask: number;
  totalAsk: number;
  bid: number;
  totalBid: number;
  time: number;
  ageSeconds: number | null;
  isStale: boolean;
  isAging: boolean;
  hasLiquidity: boolean;
  usdDepositMethod: UsdDepositMethod;
  arsWithdrawMethod: ArsWithdrawMethod;
  url: string | null;
}

export interface UsdtNetworkFee {
  withdraw: number;
  time: number;
}

export type UsdtFeesMap = Record<string, Record<string, UsdtNetworkFee>>;

export interface SourceHealth {
  ok: boolean;
  status: 'live' | 'cached' | 'stale-fallback' | 'error';
  updatedAt: string | null;
  message?: string;
}

export interface ArbitrageOpportunity {
  id: string;
  bank: OfficialUsdQuote;
  buyUsdt: CryptoQuote;
  sellUsdt: CryptoQuote;
  capitalArs: number;
  usdAcquired: number;
  usdtAcquiredGross: number;
  withdrawFeeUsdt: number;
  usdtNet: number;
  finalArs: number;
  additionalCostsArs: number;
  includedTradingFeesEstArs: number;
  netProfitArs: number;
  profitPct: number;
  usdTransferCompatibility: UsdTransferCompatibility;
  cryptoTransferType: CryptoTransferType;
  transferNetwork: string | null;
  hasStaleData: boolean;
  hasClosedMarket: boolean;
  isP2pRoute: boolean;
  isOperable: boolean;
  warnings: string[];
}

export interface ArbitrageFilterOptions {
  capitalArs: number;
  selectedBanks?: string[];
  selectedExchanges?: string[];
  onlyOperableNow?: boolean;
  includeP2p?: boolean;
  includeIncompatible?: boolean;
  maxResults?: number;
}

export interface MarketSnapshot {
  fetchedAt: string;
  capitalArs: number;
  volumeUsdt: number;
  referenceUsdAsk: number;
  cached: boolean;
  sources: {
    comparadolar: SourceHealth;
    usdtUsd: SourceHealth;
    usdtArs: SourceHealth;
    fees: SourceHealth;
  };
  officialUsd: OfficialUsdQuote[];
  usdtUsd: CryptoQuote[];
  usdtArs: CryptoQuote[];
  usdtFees: UsdtFeesMap;
  opportunities: ArbitrageOpportunity[];
}
