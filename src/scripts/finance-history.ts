import type { Locale } from '../i18n/ui';
import {
  formatArs,
  formatBuenosAiresDateTime,
  formatPct,
  formatSignedArs,
  parseArgentineNumber,
} from '../lib/finanzas/format';
import { getFinanzasCopy } from '../lib/finanzas/i18n';
import type { HistoricalSnapshot, HistoryMode } from '../lib/finanzas/types';
import { renderMultiLineChart, renderProfitChart } from './finance-charts';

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
  initialCapitalArs: number;
}): HistoryController {
  const { locale } = options;
  const t = getFinanzasCopy(locale);

  const modeBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-history-mode]'),
  );
  const bankSelect = document.getElementById(
    'fin-hist-bank',
  ) as HTMLSelectElement | null;
  const exchangeSelect = document.getElementById(
    'fin-hist-exchange',
  ) as HTMLSelectElement | null;
  const capitalInput = document.getElementById(
    'fin-hist-capital',
  ) as HTMLInputElement | null;
  const refreshBtn = document.getElementById(
    'fin-history-refresh',
  ) as HTMLButtonElement | null;

  const overviewEl = document.getElementById('fin-history-overview');
  const alertsEl = document.getElementById('fin-history-alerts');
  const kpisEl = document.getElementById('fin-history-kpis');
  const quotesTitleEl = document.getElementById('fin-chart-quotes-title');
  const quotesHost = document.getElementById('fin-chart-quotes');
  const quotesMeta = document.getElementById('fin-chart-quotes-meta');
  const usdtUsdTitleEl = document.getElementById('fin-chart-usdtusd-title');
  const usdtUsdHost = document.getElementById('fin-chart-usdtusd');
  const usdtUsdMeta = document.getElementById('fin-chart-usdtusd-meta');
  const profitTitleEl = document.getElementById('fin-chart-profit-title');
  const profitHost = document.getElementById('fin-chart-profit');
  const profitMeta = document.getElementById('fin-chart-profit-meta');
  const comparisonsHost = document.getElementById('fin-history-comparisons');

  let currentMode: HistoryMode = '24h';
  let currentBank = bankSelect?.value || 'brubank-ultra';
  let currentExchange = exchangeSelect?.value || 'fiwind';
  let capitalArs = options.initialCapitalArs;
  let data: HistoricalSnapshot | null = null;
  let isLoading = false;
  let capitalTimer: number | null = null;

  if (capitalInput) {
    capitalInput.value = new Intl.NumberFormat('es-AR', {
      maximumFractionDigits: 2,
    }).format(capitalArs);
  }

  const syncModeButtons = () => {
    for (const btn of modeBtns) {
      btn.setAttribute(
        'aria-pressed',
        btn.dataset.historyMode === currentMode ? 'true' : 'false',
      );
    }
  };

  const syncSelectOptions = (
    select: HTMLSelectElement | null,
    items: Array<{ slug: string; name: string }>,
    selectedValue: string,
  ) => {
    if (!select || items.length === 0) return;
    select.replaceChildren();
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.slug;
      opt.textContent = item.name;
      select.appendChild(opt);
    }
    select.value = items.some((i) => i.slug === selectedValue)
      ? selectedValue
      : items[0].slug;
  };

  const pctTone = (v: number | null): 'positive' | 'negative' | 'neutral' =>
    v === null
      ? 'neutral'
      : v > 0
        ? 'positive'
        : v < 0
          ? 'negative'
          : 'neutral';

  const trendLabel = (
    trend: HistoricalSnapshot['forecast']['trend'],
  ): string => {
    switch (trend) {
      case 'rising':
        return t.historyTrendRising;
      case 'falling':
        return t.historyTrendFalling;
      default:
        return t.historyTrendStable;
    }
  };

  const confidenceLabel = (
    conf: HistoricalSnapshot['forecast']['confidence'],
  ): string => {
    switch (conf) {
      case 'high':
        return t.historyConfHigh;
      case 'medium':
        return t.historyConfMedium;
      default:
        return t.historyConfLow;
    }
  };

  const renderOverview = (snap: HistoricalSnapshot) => {
    if (!overviewEl) return;
    overviewEl.replaceChildren();

    const makeCard = (cardOpts: {
      mode: HistoryMode;
      title: string;
      mainValue: string;
      subValue: string;
      footer: string;
      tone: 'positive' | 'negative' | 'neutral';
    }) => {
      const btn = el('button', 'fin-overview-card');
      btn.type = 'button';
      btn.dataset.overviewMode = cardOpts.mode;
      btn.dataset.active = currentMode === cardOpts.mode ? 'true' : 'false';
      if (cardOpts.tone !== 'neutral') btn.dataset.tone = cardOpts.tone;

      const label = el('span', 'fin-overview-label', cardOpts.title);
      const val = el(
        'strong',
        'fin-overview-value fin-num',
        cardOpts.mainValue,
      );
      const sub = el('span', 'fin-overview-sub fin-num', cardOpts.subValue);
      const foot = el('span', 'fin-overview-foot', cardOpts.footer);
      btn.append(label, val, sub, foot);

      btn.addEventListener('click', () => {
        if (currentMode === cardOpts.mode) return;
        currentMode = cardOpts.mode;
        syncModeButtons();
        void fetchHistory(false);
      });
      return btn;
    };

    const d24 = snap.overview.daily24h;
    const m30 = snap.overview.monthly30d;
    const f24 = snap.overview.forecast24h;

    overviewEl.append(
      makeCard({
        mode: '24h',
        title: t.historyOverviewDailyTitle,
        mainValue:
          d24.avgProfitPct !== null ? formatPct(d24.avgProfitPct) : '—',
        subValue:
          d24.avgProfitArs !== null ? formatSignedArs(d24.avgProfitArs) : '—',
        footer:
          locale === 'en'
            ? `${d24.observations} real samples · Pos ${d24.positivePct !== null ? `${d24.positivePct.toFixed(0)} %` : '—'}`
            : `${d24.observations} muestras reales · Pos ${d24.positivePct !== null ? `${d24.positivePct.toFixed(0)} %` : '—'}`,
        tone: pctTone(d24.avgProfitPct),
      }),
      makeCard({
        mode: '30d',
        title: t.historyOverviewMonthlyTitle,
        mainValue:
          m30.avgProfitPct !== null ? formatPct(m30.avgProfitPct) : '—',
        subValue:
          m30.avgProfitArs !== null ? formatSignedArs(m30.avgProfitArs) : '—',
        footer:
          locale === 'en'
            ? `${snap.collectionStatus.totalDaysCount}/${snap.collectionStatus.targetDays} real days recorded`
            : `${snap.collectionStatus.totalDaysCount}/${snap.collectionStatus.targetDays} días reales acumulados`,
        tone: pctTone(m30.avgProfitPct),
      }),
      makeCard({
        mode: 'forecast24h',
        title: t.historyOverviewForecastTitle,
        mainValue:
          f24.expectedProfitPct !== null
            ? formatPct(f24.expectedProfitPct)
            : '—',
        subValue:
          f24.expectedProfitArs !== null
            ? formatSignedArs(f24.expectedProfitArs)
            : '—',
        footer:
          locale === 'en'
            ? `Prob >0%: ${f24.positiveProbabilityPct !== null ? `${f24.positiveProbabilityPct.toFixed(0)} %` : '—'} · ${confidenceLabel(f24.confidence)}`
            : `Prob >0%: ${f24.positiveProbabilityPct !== null ? `${f24.positiveProbabilityPct.toFixed(0)} %` : '—'} · ${confidenceLabel(f24.confidence)}`,
        tone: pctTone(f24.expectedProfitPct),
      }),
    );
  };

  const renderHistory = () => {
    if (
      !data ||
      !kpisEl ||
      !quotesHost ||
      !usdtUsdHost ||
      !profitHost ||
      !comparisonsHost
    ) {
      return;
    }

    currentBank = data.selectedBank;
    currentExchange = data.selectedExchange;
    syncSelectOptions(bankSelect, data.availableBanks, currentBank);
    syncSelectOptions(exchangeSelect, data.availableExchanges, currentExchange);
    renderOverview(data);

    const status = data.collectionStatus;
    const stats = data.stats;
    const forecast = data.forecast;

    if (alertsEl) {
      alertsEl.replaceChildren();
      const statusBanner = el('div', 'fin-alert');
      statusBanner.dataset.tone = 'info';
      const lastTimeText = status.lastSampleAt
        ? formatBuenosAiresDateTime(status.lastSampleAt)
        : '—';
      if (currentMode === 'forecast24h') {
        statusBanner.textContent =
          locale === 'en'
            ? `24h statistical forecast built strictly from your ${forecast.samplesUsed} real samples and ${forecast.daysUsed} recorded day(s). Projections are statistical estimates, not guarantees.`
            : `Estimación estadística +24 h calculada únicamente con tus ${forecast.samplesUsed} muestras reales y ${forecast.daysUsed} día(s) registrados. Es una proyección estadística orientativa, no una garantía.`;
      } else if (currentMode === '30d') {
        statusBanner.textContent =
          locale === 'en'
            ? `Real 30-day archive (${status.storageMode.toUpperCase()}): ${status.totalDaysCount}/${status.targetDays} day(s) recorded (auto-consolidated at 00:00 ART; today shown as in-progress partial). Last capture: ${lastTimeText}.`
            : `Histórico mensual real (${status.storageMode.toUpperCase()}): ${status.totalDaysCount}/${status.targetDays} día(s) acumulados (consolidación diaria a las 00:00 ART; el día en curso figura como parcial). Última captura: ${lastTimeText}.`;
      } else {
        statusBanner.textContent =
          locale === 'en'
            ? `Real intraday tracking (${status.storageMode.toUpperCase()}): ${status.intradaySamplesCount} sample(s) in the last 24h using real local USDT/USD quotes (auto-captured every 30 min). Last capture: ${lastTimeText}.`
            : `Registro intradiario real (${status.storageMode.toUpperCase()}): ${status.intradaySamplesCount} muestra(s) en últimas 24 h con USDT/USD local real (captura automática cada 30 min). Última captura: ${lastTimeText}.`;
      }
      alertsEl.appendChild(statusBanner);

      if (currentMode !== 'forecast24h') {
        const missingParts: string[] = [];
        if (stats.missingUsdSlots > 0) {
          missingParts.push(
            locale === 'en'
              ? `${stats.missingUsdSlots} Official USD gaps`
              : `${stats.missingUsdSlots} sin Dólar Oficial`,
          );
        }
        if (stats.missingUsdtUsdSlots > 0) {
          missingParts.push(
            locale === 'en'
              ? `${stats.missingUsdtUsdSlots} USDT/USD gaps`
              : `${stats.missingUsdtUsdSlots} sin USDT/USD`,
          );
        }
        if (stats.missingUsdtArsSlots > 0) {
          missingParts.push(
            locale === 'en'
              ? `${stats.missingUsdtArsSlots} USDT/ARS gaps`
              : `${stats.missingUsdtArsSlots} sin USDT/ARS`,
          );
        }
        if (missingParts.length > 0) {
          const warn = el('div', 'fin-alert');
          warn.dataset.tone = 'warning';
          warn.textContent = `${t.historyMissingNotice} ${missingParts.join(' · ')}.`;
          alertsEl.appendChild(warn);
        }
      }
    }

    // KPIs principales según modo activo
    kpisEl.replaceChildren();
    const makeKpi = (
      label: string,
      val: string,
      sub: string,
      tone: 'neutral' | 'positive' | 'negative' = 'neutral',
    ) => {
      const box = el('div', 'fin-kpi');
      if (tone !== 'neutral') box.dataset.tone = tone;
      box.append(
        el('span', 'fin-kpi-label', label),
        el('strong', 'fin-kpi-value', val),
        el('span', 'fin-kpi-sub', sub),
      );
      return box;
    };

    if (currentMode === 'forecast24h') {
      kpisEl.append(
        makeKpi(
          t.historyForecastExpected,
          forecast.expectedProfitPct !== null
            ? formatPct(forecast.expectedProfitPct)
            : '—',
          forecast.expectedProfitArs !== null
            ? formatSignedArs(forecast.expectedProfitArs)
            : '—',
          pctTone(forecast.expectedProfitPct),
        ),
        makeKpi(
          t.historyForecastRange,
          forecast.lowProfitPct !== null && forecast.highProfitPct !== null
            ? `${formatPct(forecast.lowProfitPct)} .. ${formatPct(forecast.highProfitPct)}`
            : '—',
          forecast.lowProfitArs !== null && forecast.highProfitArs !== null
            ? `${formatSignedArs(forecast.lowProfitArs)} .. ${formatSignedArs(forecast.highProfitArs)}`
            : '—',
        ),
        makeKpi(
          t.historyForecastProb,
          forecast.positiveProbabilityPct !== null
            ? `${forecast.positiveProbabilityPct.toFixed(1)} %`
            : '—',
          `${forecast.samplesUsed} ${locale === 'en' ? 'intraday obs.' : 'muestras 24h'} · ${forecast.daysUsed} ${locale === 'en' ? 'days' : 'días'}`,
          forecast.positiveProbabilityPct !== null &&
            forecast.positiveProbabilityPct >= 50
            ? 'positive'
            : 'neutral',
        ),
        makeKpi(
          t.historyForecastTrend,
          trendLabel(forecast.trend),
          locale === 'en' ? '24h damped slope' : 'Pendiente amortiguada 24 h',
          forecast.trend === 'rising'
            ? 'positive'
            : forecast.trend === 'falling'
              ? 'negative'
              : 'neutral',
        ),
        makeKpi(
          t.historyForecastBestWindow,
          forecast.bestWindowArt ? forecast.bestWindowArt.label : '—',
          forecast.bestWindowArt
            ? `${formatPct(forecast.bestWindowArt.avgProfitPct)} (${forecast.bestWindowArt.samples} obs.)`
            : '—',
        ),
        makeKpi(
          t.historyForecastConfidence,
          confidenceLabel(forecast.confidence),
          locale === 'en'
            ? `${status.totalDaysCount}/${status.targetDays} real days`
            : `${status.totalDaysCount}/${status.targetDays} días reales`,
        ),
      );
    } else {
      kpisEl.append(
        makeKpi(
          t.historyKpiAvgProfit,
          stats.avgProfitPct !== null ? formatPct(stats.avgProfitPct) : '—',
          stats.avgProfitArs !== null
            ? formatSignedArs(stats.avgProfitArs)
            : '—',
          pctTone(stats.avgProfitPct),
        ),
        makeKpi(
          t.historyKpiMaxProfit,
          stats.maxProfitPct !== null ? formatPct(stats.maxProfitPct) : '—',
          stats.maxProfitAt
            ? `${formatSignedArs(stats.maxProfitArs ?? 0)} · ${formatBuenosAiresDateTime(stats.maxProfitAt)}`
            : '—',
          pctTone(stats.maxProfitPct),
        ),
        makeKpi(
          t.historyKpiMinProfit,
          stats.minProfitPct !== null ? formatPct(stats.minProfitPct) : '—',
          stats.minProfitAt
            ? formatBuenosAiresDateTime(stats.minProfitAt)
            : '—',
          pctTone(stats.minProfitPct),
        ),
        makeKpi(
          t.historyKpiPositivePct,
          stats.positivePct !== null
            ? `${stats.positivePct.toFixed(1)} %`
            : '—',
          currentMode === '30d'
            ? `${stats.positiveObservations} ${locale === 'en' ? 'samples' : 'muestras'}`
            : `${stats.positiveObservations}/${stats.validArbitrageSlots}`,
          stats.positivePct !== null && stats.positivePct >= 50
            ? 'positive'
            : 'neutral',
        ),
        makeKpi(
          t.historyKpiAvgGap,
          stats.avgGapPct !== null ? formatPct(stats.avgGapPct) : '—',
          stats.latestGapPct !== null
            ? `${locale === 'en' ? 'Latest' : 'Última'}: ${formatPct(stats.latestGapPct)}`
            : '—',
        ),
        makeKpi(
          t.historyKpiCoverage,
          `${stats.coveragePct.toFixed(0)} %`,
          currentMode === '30d'
            ? `${stats.validArbitrageSlots}/${status.targetDays} ${locale === 'en' ? 'days' : 'días'}`
            : `${stats.validArbitrageSlots}/${stats.totalSlots} ${locale === 'en' ? 'samples' : 'muestras'}`,
        ),
      );
    }

    // Gráficos
    if (currentMode === 'forecast24h') {
      if (quotesTitleEl) {
        quotesTitleEl.textContent = t.historyChartForecastQuotesTitle;
      }
      if (usdtUsdTitleEl) {
        usdtUsdTitleEl.textContent =
          locale === 'en'
            ? 'Projected local USDT/USD'
            : 'USDT/USD local proyectado';
      }
      if (profitTitleEl) {
        profitTitleEl.textContent = t.historyChartForecastProfitTitle;
      }

      const fPts = forecast.hourlyPoints;
      const fTimes = fPts.map((p) => p.epochMs);

      if (quotesMeta) {
        quotesMeta.textContent = '+4h .. +24h ART';
      }
      renderMultiLineChart(quotesHost, {
        locale,
        timestamps: fTimes,
        series: [
          {
            label:
              locale === 'en'
                ? 'Projected USD Oficial'
                : 'USD Oficial proyectado',
            color: '#8bb9ff',
            dashed: true,
            values: fPts.map((p) => p.expectedUsdAsk),
          },
          {
            label:
              locale === 'en' ? 'Projected USDT/ARS' : 'USDT/ARS proyectado',
            color: '#4ade80',
            dashed: true,
            values: fPts.map((p) => p.expectedUsdtArsBid),
          },
        ],
        formatValue: (v) => formatArs(v),
        emptyText: t.historyNoData,
        ariaLabel: t.historyChartForecastQuotesTitle,
      });

      if (usdtUsdMeta) {
        usdtUsdMeta.textContent = currentExchange;
      }
      renderMultiLineChart(usdtUsdHost, {
        locale,
        timestamps: fTimes,
        series: [
          {
            label:
              locale === 'en'
                ? 'Projected USDT/USD'
                : 'USDT/USD local proyectado',
            color: '#fbbf24',
            dashed: true,
            values: fPts.map((p) => p.expectedUsdtUsdAsk),
          },
        ],
        formatValue: (v) => `US$ ${v.toFixed(4)}`,
        emptyText: t.historyNoData,
        ariaLabel:
          locale === 'en'
            ? 'Projected local USDT/USD'
            : 'USDT/USD local proyectado',
      });

      if (profitMeta) {
        profitMeta.textContent = formatArs(data.capitalArs);
      }
      renderMultiLineChart(profitHost, {
        locale,
        timestamps: fTimes,
        series: [
          {
            label: locale === 'en' ? 'Expected (%)' : 'Esperado (%)',
            color: '#4ade80',
            values: fPts.map((p) => p.expectedProfitPct),
          },
          {
            label: locale === 'en' ? 'Upper +1σ' : 'Banda alta (+1σ)',
            color: '#8bb9ff',
            dashed: true,
            values: fPts.map((p) => p.highProfitPct),
          },
          {
            label: locale === 'en' ? 'Lower -1σ' : 'Banda baja (-1σ)',
            color: '#f87171',
            dashed: true,
            values: fPts.map((p) => p.lowProfitPct),
          },
        ],
        formatValue: (v) => formatPct(v),
        emptyText: t.historyNoData,
        ariaLabel: t.historyChartForecastProfitTitle,
      });
    } else {
      if (quotesTitleEl) quotesTitleEl.textContent = t.historyChartQuotesTitle;
      if (usdtUsdTitleEl)
        usdtUsdTitleEl.textContent = t.historyChartUsdtUsdTitle;
      if (profitTitleEl) profitTitleEl.textContent = t.historyChartProfitTitle;

      const timestamps = data.series.map((p) => p.epochMs);

      if (quotesMeta) {
        quotesMeta.textContent =
          stats.latestGapPct !== null
            ? `${locale === 'en' ? 'Latest gap' : 'Última brecha'}: ${formatPct(stats.latestGapPct)}`
            : '';
      }
      renderMultiLineChart(quotesHost, {
        locale,
        timestamps,
        series: [
          {
            label:
              locale === 'en' ? 'Official USD (ask)' : 'Dólar Oficial (ask)',
            color: '#8bb9ff',
            values: data.series.map((p) => p.usdOficialAsk),
          },
          {
            label: 'USDT / ARS (bid)',
            color: '#4ade80',
            values: data.series.map((p) => p.usdtArsBid),
          },
        ],
        formatValue: (v) => formatArs(v),
        emptyText: t.historyNoData,
        ariaLabel: t.historyChartQuotesTitle,
      });

      if (usdtUsdMeta) {
        usdtUsdMeta.textContent = currentExchange;
      }
      renderMultiLineChart(usdtUsdHost, {
        locale,
        timestamps,
        series: [
          {
            label:
              locale === 'en'
                ? 'Local USDT/USD (ask)'
                : 'USDT/USD local real (ask)',
            color: '#fbbf24',
            values: data.series.map((p) => p.usdtUsdAsk),
          },
        ],
        formatValue: (v) => `US$ ${v.toFixed(4)}`,
        emptyText: t.historyNoData,
        ariaLabel: t.historyChartUsdtUsdTitle,
      });

      if (profitMeta) {
        profitMeta.textContent = formatArs(data.capitalArs);
      }
      renderProfitChart(profitHost, {
        locale,
        timestamps,
        pctValues: data.series.map((p) => p.profitPct),
        arsValues: data.series.map((p) => p.profitArs),
        formatPctVal: (v) => formatPct(v),
        formatArsVal: (v) => formatSignedArs(v),
        emptyText: t.historyNoData,
        ariaLabel: t.historyChartProfitTitle,
      });
    }

    // Tabla comparativa entre plataformas
    comparisonsHost.replaceChildren();
    if (data.comparisons.length === 0) {
      const empty = el('div', 'fin-empty');
      empty.textContent = t.historyNoData;
      comparisonsHost.appendChild(empty);
      return;
    }

    const wrapper = el('div', 'table-wrapper');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-labelledby', 'fin-history-comp-title');

    const table = el('table', 'fin-table');
    table.appendChild(el('caption', undefined, t.historyComparisonTitle));

    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    const cols =
      locale === 'en'
        ? [
            'Bank → Exchange',
            'Avg USD ask',
            'Avg USDT/USD',
            'Avg USDT/ARS bid',
            'Avg gap',
            'Avg return',
            'Max return',
            '% positive',
            'Coverage',
          ]
        : [
            'Banco → Exchange',
            'Prom. USD ask',
            'Prom. USDT/USD',
            'Prom. USDT/ARS bid',
            'Brecha prom.',
            'Rent. prom.',
            'Rent. máx.',
            '% positivas',
            'Cobertura',
          ];
    for (let i = 0; i < cols.length; i++) {
      const th = el('th', i >= 1 ? 'is-num' : undefined, cols[i]);
      th.scope = 'col';
      hRow.appendChild(th);
    }
    thead.appendChild(hRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of data.comparisons) {
      const tr = document.createElement('tr');
      if (
        row.bankSlug === data.selectedBank &&
        row.exchangeSlug === data.selectedExchange
      ) {
        tr.dataset.selected = 'true';
      }

      const th = el('th', undefined, `${row.bankName} → ${row.exchangeName}`);
      th.scope = 'row';

      const tdUsd = el(
        'td',
        'is-num',
        row.avgUsdAsk !== null ? formatArs(row.avgUsdAsk) : '—',
      );
      tdUsd.dataset.label = cols[1];

      const tdUsdtUsd = el(
        'td',
        'is-num',
        row.avgUsdtUsdAsk !== null
          ? `US$ ${row.avgUsdtUsdAsk.toFixed(4)}`
          : '—',
      );
      tdUsdtUsd.dataset.label = cols[2];

      const tdArs = el(
        'td',
        'is-num',
        row.avgUsdtArsBid !== null ? formatArs(row.avgUsdtArsBid) : '—',
      );
      tdArs.dataset.label = cols[3];

      const tdGap = el(
        'td',
        'is-num',
        row.avgGapPct !== null ? formatPct(row.avgGapPct) : '—',
      );
      tdGap.dataset.label = cols[4];

      const tdAvg = el(
        'td',
        `is-num ${
          row.avgProfitPct !== null && row.avgProfitPct >= 0
            ? 'fin-profit-pos'
            : 'fin-profit-neg'
        }`,
        row.avgProfitPct !== null ? formatPct(row.avgProfitPct) : '—',
      );
      tdAvg.dataset.label = cols[5];

      const tdMax = el(
        'td',
        'is-num',
        row.maxProfitPct !== null ? formatPct(row.maxProfitPct) : '—',
      );
      tdMax.dataset.label = cols[6];

      const tdPos = el(
        'td',
        'is-num',
        row.positivePct !== null ? `${row.positivePct.toFixed(0)} %` : '—',
      );
      tdPos.dataset.label = cols[7];

      const tdCov = el(
        'td',
        'is-num',
        `${row.coveragePct.toFixed(0)} % (${row.validObservations})`,
      );
      tdCov.dataset.label = cols[8];

      tr.append(th, tdUsd, tdUsdtUsd, tdArs, tdGap, tdAvg, tdMax, tdPos, tdCov);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    comparisonsHost.appendChild(wrapper);
  };

  const fetchHistory = async (forceRefresh = false) => {
    if (isLoading) return;
    isLoading = true;
    if (refreshBtn) refreshBtn.disabled = true;

    try {
      const qs = new URLSearchParams({
        mode: currentMode,
        bank: currentBank,
        exchange: currentExchange,
        capital: String(Math.round(capitalArs)),
      });
      if (forceRefresh) qs.set('refresh', '1');

      const response = await fetch(`/api/finanzas/history?${qs.toString()}`, {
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
      data = (await response.json()) as HistoricalSnapshot;
      renderHistory();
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

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.historyMode as HistoryMode | undefined;
      if (!next || next === currentMode) return;
      currentMode = next;
      syncModeButtons();
      void fetchHistory(false);
    });
  }

  bankSelect?.addEventListener('change', () => {
    currentBank = bankSelect.value;
    void fetchHistory(false);
  });

  exchangeSelect?.addEventListener('change', () => {
    currentExchange = exchangeSelect.value;
    void fetchHistory(false);
  });

  capitalInput?.addEventListener('input', () => {
    const parsed = parseArgentineNumber(capitalInput.value);
    if (parsed !== null) {
      capitalArs = Math.min(500_000_000, Math.max(1000, parsed));
      if (capitalTimer !== null) window.clearTimeout(capitalTimer);
      capitalTimer = window.setTimeout(() => {
        void fetchHistory(false);
      }, 450);
    }
  });

  capitalInput?.addEventListener('blur', () => {
    const parsed = parseArgentineNumber(capitalInput.value);
    const val = parsed ?? capitalArs;
    capitalInput.value = new Intl.NumberFormat('es-AR', {
      maximumFractionDigits: 2,
    }).format(val);
  });

  refreshBtn?.addEventListener('click', () => {
    void fetchHistory(true);
  });

  return {
    ensureLoaded: async () => {
      if (!data) await fetchHistory(false);
      else renderHistory();
    },
    refresh: async () => {
      await fetchHistory(true);
    },
  };
}
