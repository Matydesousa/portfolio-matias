import type { Locale } from '../i18n/ui';
import {
  formatArs,
  formatBuenosAiresDateTime,
  formatPct,
} from '../lib/finanzas/format';
import { getFinanzasCopy } from '../lib/finanzas/i18n';
import type {
  MarketStatisticsSnapshot,
  StatsBucketPoint,
} from '../lib/finanzas/types';
import { renderMultiLineChart } from './finance-charts';

export interface HistoryController {
  ensureLoaded: () => Promise<void>;
  refresh: () => Promise<void>;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createHistoryController(options: {
  locale: Locale;
  initialCapitalArs?: number;
}): HistoryController {
  const { locale } = options;
  const t = getFinanzasCopy(locale);

  const p2pBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-stats-p2p]'),
  );
  const priceRangeBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-price-range]'),
  );
  const refreshBtn = document.getElementById(
    'fin-history-refresh',
  ) as HTMLButtonElement | null;
  const alertsEl = document.getElementById('fin-history-alerts');

  const chartRet24h = document.getElementById('fin-chart-ret-24h');
  const metaRet24h = document.getElementById('fin-meta-ret-24h');
  const chartRet30d = document.getElementById('fin-chart-ret-30d');
  const metaRet30d = document.getElementById('fin-meta-ret-30d');
  const chartRetForecast = document.getElementById('fin-chart-ret-forecast');
  const metaRetForecast = document.getElementById('fin-meta-ret-forecast');

  const chartPriceUsd = document.getElementById('fin-chart-price-usd');
  const metaPriceUsd = document.getElementById('fin-meta-price-usd');
  const chartPriceUsdtUsd = document.getElementById('fin-chart-price-usdtusd');
  const metaPriceUsdtUsd = document.getElementById('fin-meta-price-usdtusd');
  const chartPriceUsdtArs = document.getElementById('fin-chart-price-usdtars');
  const metaPriceUsdtArs = document.getElementById('fin-meta-price-usdtars');

  let includeP2p = false;
  const priceRanges: Record<'usd' | 'usdtusd' | 'usdtars', '24h' | '30d'> = {
    usd: '24h',
    usdtusd: '24h',
    usdtars: '24h',
  };
  let data: MarketStatisticsSnapshot | null = null;
  let isLoading = false;

  const syncP2pButtons = () => {
    for (const btn of p2pBtns) {
      const val = btn.dataset.statsP2p === 'true';
      btn.setAttribute('aria-pressed', val === includeP2p ? 'true' : 'false');
    }
  };

  const syncPriceRangeButtons = () => {
    for (const btn of priceRangeBtns) {
      const raw = btn.dataset.priceRange ?? '';
      const [key, range] = raw.split(':') as [
        'usd' | 'usdtusd' | 'usdtars',
        '24h' | '30d',
      ];
      if (!key || !range) continue;
      btn.setAttribute(
        'aria-pressed',
        priceRanges[key] === range ? 'true' : 'false',
      );
    }
  };

  const renderSummaryPills = (
    container: HTMLElement | null,
    points: StatsBucketPoint[],
    formatVal: (v: number) => string,
    extraBadgeText?: string,
  ) => {
    if (!container) return;
    container.replaceChildren();
    if (extraBadgeText) {
      const badge = el('span', 'fin-badge', extraBadgeText);
      badge.dataset.tone = 'accent';
      container.appendChild(badge);
    }
    if (points.length === 0) return;

    const minVal = Math.min(...points.map((p) => p.min));
    const maxVal = Math.max(...points.map((p) => p.max));
    const totalCount = points.reduce((s, p) => s + (p.count || 1), 0);
    const avgVal =
      points.reduce((s, p) => s + p.avg * (p.count || 1), 0) / totalCount;

    const addPill = (label: string, val: number) => {
      const pill = el(
        'span',
        'fin-stat-pill fin-num',
        `${label}: ${formatVal(val)}`,
      );
      container.appendChild(pill);
    };
    addPill(t.statsSeriesMin, minVal);
    addPill(t.statsSeriesAvg, avgVal);
    addPill(t.statsSeriesMax, maxVal);
  };

  const renderBandChart = (params: {
    host: HTMLElement | null;
    metaHost: HTMLElement | null;
    points: StatsBucketPoint[];
    formatVal: (v: number) => string;
    ariaLabel: string;
    lowerIsBetter?: boolean;
    dashed?: boolean;
    extraBadge?: string;
  }) => {
    const {
      host,
      metaHost,
      points,
      formatVal,
      ariaLabel,
      lowerIsBetter = false,
      dashed = false,
      extraBadge,
    } = params;
    renderSummaryPills(metaHost, points, formatVal, extraBadge);
    if (!host) return;

    const timestamps = points.map((p) => p.epochMs);
    const maxColor = lowerIsBetter ? '#f87171' : '#4ade80';
    const minColor = lowerIsBetter ? '#4ade80' : '#f87171';

    renderMultiLineChart(host, {
      locale,
      timestamps,
      series: [
        {
          label: t.statsSeriesMax,
          color: maxColor,
          dashed,
          values: points.map((p) => p.max),
        },
        {
          label: t.statsSeriesAvg,
          color: '#8bb9ff',
          dashed,
          values: points.map((p) => p.avg),
        },
        {
          label: t.statsSeriesMin,
          color: minColor,
          dashed,
          values: points.map((p) => p.min),
        },
      ],
      formatValue: formatVal,
      emptyText: t.historyNoData,
      ariaLabel,
    });
  };

  const confidenceText = (c: 'low' | 'medium' | 'high'): string => {
    switch (c) {
      case 'high':
        return t.statsConfHigh;
      case 'medium':
        return t.statsConfMedium;
      default:
        return t.statsConfLow;
    }
  };

  const renderStats = () => {
    if (!data) return;

    const status = data.collectionStatus;
    if (alertsEl) {
      alertsEl.replaceChildren();
      const info = el('div', 'fin-alert');
      info.dataset.tone = 'info';
      const lastStr = status.lastSampleAt
        ? formatBuenosAiresDateTime(status.lastSampleAt)
        : '—';
      const p2pModeLabel = includeP2p ? t.statsP2pYes : t.statsP2pNo;
      info.textContent =
        locale === 'en'
          ? `Real KV tracking (${status.storageMode.toUpperCase()} · ${p2pModeLabel}): ${status.samples24hCount} sample(s) in last 24h (${status.hours24hCount}h) · ${status.totalDaysCount}/${status.targetDays} real day(s) recorded. Last capture: ${lastStr}.`
          : `Recolección real (${status.storageMode.toUpperCase()} · ${p2pModeLabel}): ${status.samples24hCount} muestra(s) en últimas 24 h (${status.hours24hCount} h) · ${status.totalDaysCount}/${status.targetDays} día(s) reales acumulados. Última captura: ${lastStr}.`;
      alertsEl.appendChild(info);
    }

    const retGroup = includeP2p ? data.returns.withP2p : data.returns.noP2p;

    // 1. Rendimiento últimas 24 h (por hora)
    renderBandChart({
      host: chartRet24h,
      metaHost: metaRet24h,
      points: retGroup.hourly24h,
      formatVal: (v) => formatPct(v),
      ariaLabel: t.statsChart1Title,
    });

    // 2. Rendimiento últimos 30 días (por día)
    renderBandChart({
      host: chartRet30d,
      metaHost: metaRet30d,
      points: retGroup.daily30d,
      formatVal: (v) => formatPct(v),
      ariaLabel: t.statsChart2Title,
    });

    // 3. Estimación próximas 24 h (guía estadística — exige >= 6h o >= 2 días reales)
    const f = retGroup.forecast24h;
    if (!f.hasEnoughData) {
      if (metaRetForecast) {
        metaRetForecast.replaceChildren();
        const badgeText =
          locale === 'en'
            ? `Collecting (${f.currentHours}/${f.requiredHours} h)`
            : `En recolección (${f.currentHours}/${f.requiredHours} h)`;
        const badge = el('span', 'fin-badge', badgeText);
        badge.dataset.tone = 'warning';
        metaRetForecast.appendChild(badge);
      }
      if (chartRetForecast) {
        const msg =
          locale === 'en'
            ? `Collecting real data: at least ${f.requiredHours} real hours (or 2 days) are required to forecast the next 24h. Progress: ${f.currentHours} / ${f.requiredHours} h (${f.samplesUsed} sample(s), auto-captured every 15 min).`
            : `En recolección: se necesitan al menos ${f.requiredHours} horas reales (o 2 días) para estimar las próximas 24 h. Progreso actual: ${f.currentHours} / ${f.requiredHours} h (${f.samplesUsed} muestra(s), captura automática cada 15 min).`;
        chartRetForecast.replaceChildren(el('div', 'fin-empty', msg));
      }
    } else {
      renderBandChart({
        host: chartRetForecast,
        metaHost: metaRetForecast,
        points: f.points,
        formatVal: (v) => formatPct(v),
        ariaLabel: t.statsChart3Title,
        dashed: true,
        extraBadge: confidenceText(f.confidence),
      });
    }

    // 4. Dólar Oficial (compra USD)
    const usdPoints =
      priceRanges.usd === '30d'
        ? data.prices.usdOficial.daily30d
        : data.prices.usdOficial.hourly24h;
    renderBandChart({
      host: chartPriceUsd,
      metaHost: metaPriceUsd,
      points: usdPoints,
      formatVal: (v) => formatArs(v),
      ariaLabel: t.statsChart4Title,
      lowerIsBetter: true,
    });

    // 5. Compra USDT por USD
    const usdtUsdBranch = includeP2p
      ? data.prices.usdtUsd.withP2p
      : data.prices.usdtUsd.noP2p;
    const usdtUsdPoints =
      priceRanges.usdtusd === '30d'
        ? usdtUsdBranch.daily30d
        : usdtUsdBranch.hourly24h;
    renderBandChart({
      host: chartPriceUsdtUsd,
      metaHost: metaPriceUsdtUsd,
      points: usdtUsdPoints,
      formatVal: (v) => `US$ ${v.toFixed(4)}`,
      ariaLabel: t.statsChart5Title,
      lowerIsBetter: true,
    });

    // 6. Venta USDT a ARS
    const usdtArsBranch = includeP2p
      ? data.prices.usdtArs.withP2p
      : data.prices.usdtArs.noP2p;
    const usdtArsPoints =
      priceRanges.usdtars === '30d'
        ? usdtArsBranch.daily30d
        : usdtArsBranch.hourly24h;
    renderBandChart({
      host: chartPriceUsdtArs,
      metaHost: metaPriceUsdtArs,
      points: usdtArsPoints,
      formatVal: (v) => formatArs(v),
      ariaLabel: t.statsChart6Title,
    });
  };

  const fetchStats = async (forceRefresh = false) => {
    if (isLoading) return;
    isLoading = true;
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      const url = forceRefresh
        ? '/api/finanzas/history?refresh=1'
        : '/api/finanzas/history';
      const response = await fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (response.status === 401) {
        window.location.assign(
          locale === 'en' ? '/en/?finanzas=auth' : '/?finanzas=auth',
        );
        return;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      data = (await response.json()) as MarketStatisticsSnapshot;
      renderStats();
    } catch (error) {
      if (alertsEl) {
        alertsEl.replaceChildren();
        const box = el('div', 'fin-alert');
        box.dataset.tone = 'error';
        box.textContent = `${t.historyError} (${
          error instanceof Error ? error.message : 'Error'
        })`;
        alertsEl.appendChild(box);
      }
    } finally {
      isLoading = false;
      if (refreshBtn) refreshBtn.disabled = false;
    }
  };

  for (const btn of p2pBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.statsP2p === 'true';
      if (next === includeP2p) return;
      includeP2p = next;
      syncP2pButtons();
      renderStats();
    });
  }

  for (const btn of priceRangeBtns) {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.priceRange ?? '';
      const [key, range] = raw.split(':') as [
        'usd' | 'usdtusd' | 'usdtars',
        '24h' | '30d',
      ];
      if (!key || (range !== '24h' && range !== '30d')) return;
      if (priceRanges[key] === range) return;
      priceRanges[key] = range;
      syncPriceRangeButtons();
      renderStats();
    });
  }

  refreshBtn?.addEventListener('click', () => {
    void fetchStats(true);
  });

  syncP2pButtons();
  syncPriceRangeButtons();

  return {
    ensureLoaded: async () => {
      if (!data) await fetchStats(false);
      else renderStats();
    },
    refresh: async () => {
      await fetchStats(true);
    },
  };
}
