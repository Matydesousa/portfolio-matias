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

/* ---------------- ENTIDADES Y NORMATIVA ---------------- */

export type EntityKind = 'bank' | 'wallet' | 'broker' | 'exchange';

export type LimitStatus =
  'api_live' | 'documented' | 'personalized' | 'not_published';

export type LimitSourceKind = 'api' | 'docs' | 'bcra_normative' | 'unavailable';

export interface LimitField {
  status: LimitStatus;
  valueEs: string;
  valueEn: string;
  shortEs?: string;
  shortEn?: string;
  sourceKind: LimitSourceKind;
}

export interface EntityLimits {
  perOperation: LimitField;
  daily: LimitField;
  weekly: LimitField;
  monthly: LimitField;
  annual: LimitField;
  deposits: LimitField;
  withdrawals: LimitField;
  transfers: LimitField;
  conversions: LimitField;
}

export type EntityOperationType =
  | 'usd_oficial'
  | 'usd_mep_ccl'
  | 'crypto_trade'
  | 'p2p'
  | 'deposit_withdraw'
  | 'transfers';

export type ArcaReportingScope =
  'local_50m' | 'alyc_100m' | 'psav_local_50m' | 'local_rail_50m' | 'offshore';

export interface ArcaReportingInfo {
  scope: ArcaReportingScope;
  monthlyThresholdArs: number | null;
  monthlyShortEs: string;
  monthlyShortEn: string;
  dailyShortEs: string;
  dailyShortEn: string;
  detailEs: string;
  detailEn: string;
}

export interface EntityRecord {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  kind: EntityKind;
  officialUrl: string | null;
  supportedCurrencies: string[];
  supportedOperations: EntityOperationType[];
  arcaReporting: ArcaReportingInfo;
  limits: EntityLimits;
  commissionsEs: string;
  commissionsEn: string;
  networkWithdrawFees?: Record<string, number>;
  hoursLabel: string;
  is24x7: boolean;
  conditionsEs: string;
  conditionsEn: string;
  verificationEs: string;
  verificationEn: string;
  sourceName: string;
  sourceUrl: string | null;
  sourceType: 'official_api' | 'official_docs' | 'aggregator_api';
  updatedAt: string;
  apiEnriched: boolean;
  comparadolarSlugs: string[];
  criptoyaSlugs: string[];
}

export interface RegulatoryRule {
  id: string;
  authority: 'ARCA' | 'BCRA';
  category: 'operational_limit' | 'reporting_threshold';
  titleEs: string;
  titleEn: string;
  summaryEs: string;
  summaryEn: string;
  amountTextEs: string;
  amountTextEn: string;
  noteEs: string;
  noteEn: string;
  sourceUrl: string;
  updatedAt: string;
}

export interface EntitiesCatalogSnapshot {
  fetchedAt: string;
  nextRefreshAt: string;
  cached: boolean;
  refreshIntervalHours: 24;
  uvaValue: number | null;
  uvaDate: string | null;
  entities: EntityRecord[];
  regulations: RegulatoryRule[];
  sources: Record<string, SourceHealth>;
}

/* ---------------- ANÁLISIS HISTÓRICO ---------------- */

export type HistoryRange = '24h' | '7d' | '15d' | '30d';

export type HistoryMissingLeg = 'usd_oficial' | 'usdt_usd' | 'usdt_ars';

export interface HistoricalPoint {
  timestamp: string;
  epochMs: number;
  usdOficialAsk: number | null;
  usdOficialBid: number | null;
  usdtArsBid: number | null;
  usdtArsAsk: number | null;
  usdtUsdAsk: number | null;
  usdtUsdEstimatedLocalAsk: number | null;
  gapPct: number | null;
  profitPct: number | null;
  profitArs: number | null;
  estimatedLocalProfitPct: number | null;
  estimatedLocalProfitArs: number | null;
  isContemporaneous: boolean;
  missingLegs: HistoryMissingLeg[];
}

export interface HistoricalSummaryStats {
  totalSlots: number;
  validArbitrageSlots: number;
  missingUsdSlots: number;
  missingUsdtArsSlots: number;
  missingUsdtUsdSlots: number;
  coveragePct: number;
  avgProfitPct: number | null;
  maxProfitPct: number | null;
  maxProfitAt: string | null;
  minProfitPct: number | null;
  minProfitAt: string | null;
  positiveObservations: number;
  positivePct: number | null;
  avgGapPct: number | null;
  latestGapPct: number | null;
  avgProfitArs: number | null;
  maxProfitArs: number | null;
}

export interface PlatformHistoryComparison {
  bankSlug: string;
  bankName: string;
  exchangeSlug: string;
  exchangeName: string;
  validObservations: number;
  coveragePct: number;
  avgUsdAsk: number | null;
  avgUsdtArsBid: number | null;
  avgGapPct: number | null;
  avgProfitPct: number | null;
  maxProfitPct: number | null;
  positivePct: number | null;
}

export interface HistoricalSnapshot {
  fetchedAt: string;
  range: HistoryRange;
  capitalArs: number;
  selectedBank: string;
  selectedExchange: string;
  usdtUsdSource: 'kraken' | 'coinbase' | 'none';
  usdtUsdMethodologyNoteEs: string;
  usdtUsdMethodologyNoteEn: string;
  currentLocalSpreadRatio: number | null;
  withdrawFeeUsdt: number;
  availableBanks: Array<{ slug: string; name: string }>;
  availableExchanges: Array<{
    slug: string;
    name: string;
    source: 'comparadolar' | 'binance';
  }>;
  series: HistoricalPoint[];
  stats: HistoricalSummaryStats;
  comparisons: PlatformHistoryComparison[];
  sources: Record<string, SourceHealth>;
}

/* ---------------- TOP ENTIDADES MÁS CALIENTES ---------------- */

export type HotEntityRole = 'usd_buy' | 'usdt_buy' | 'usdt_sell';

export type HotEntityCategoryFilter = 'all' | 'banks' | 'exchanges';

export interface HotEntityRankItem {
  rank: number;
  entityId: string;
  name: string;
  kind: EntityKind;
  logoUrl: string | null;
  officialUrl: string | null;
  heatScore: number;
  breakdown: {
    priceScore: number;
    arbitrageScore: number;
    versatilityScore: number;
    availabilityScore: number;
  };
  roles: HotEntityRole[];
  is24x7: boolean;
  isOpenNow: boolean;
  hasStaleOnly: boolean;
  hasLocalFiatRail: boolean;
  isP2pOnly: boolean;
  bestUsdOficialAsk: number | null;
  bestUsdtUsdAsk: number | null;
  bestUsdtArsBid: number | null;
  minWithdrawFeeUsdt: number | null;
  bestRouteProfitPct: number | null;
  topRoutesCount: number;
  bankSlugs: string[];
  exchangeSlugs: string[];
  catalogEntityId: string | null;
}

export interface HotEntitiesRankingResult {
  computedAt: string;
  evaluatedRoutesCount: number;
  usedOffHoursFallback: boolean;
  totalCandidates: number;
  items: HotEntityRankItem[];
}
