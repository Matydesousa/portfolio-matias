import type { Locale } from '../i18n/ui';
import {
  formatArs,
  formatBuenosAiresDateTime,
  formatPct,
  formatSignedArs,
  parseArgentineNumber,
} from '../lib/finanzas/format';
import { getFinanzasCopy } from '../lib/finanzas/i18n';
import type { HistoricalSnapshot, HistoryRange } from '../lib/finanzas/types';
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

  const rangeBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-history-range]'),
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
  const estimateCheckbox = document.getElementById(
    'fin-hist-estimate',
  ) as HTMLInputElement | null;
  const refreshBtn = document.getElementById(
    'fin-history-refresh',
  ) as HTMLButtonElement | null;

  const alertsEl = document.getElementById('fin-history-alerts');
  const kpisEl = document.getElementById('fin-history-kpis');
  const quotesHost = document.getElementById('fin-chart-quotes');
  const quotesMeta = document.getElementById('fin-chart-quotes-meta');
  const usdtUsdHost = document.getElementById('fin-chart-usdtusd');
  const usdtUsdMeta = document.getElementById('fin-chart-usdtusd-meta');
  const profitHost = document.getElementById('fin-chart-profit');
  const profitMeta = document.getElementById('fin-chart-profit-meta');
  const comparisonsHost = document.getElementById('fin-history-comparisons');

  let currentRange: HistoryRange = '30d';
  let currentBank = bankSelect?.value || 'brubank-ultra';
  let currentExchange = exchangeSelect?.value || 'fiwind-cripto';
  let capitalArs = options.initialCapitalArs;
  let data: HistoricalSnapshot | null = null;
  let isLoading = false;
  let capitalTimer: number | null = null;

  if (capitalInput) {
    capitalInput.value = new Intl.NumberFormat('es-AR', {
      maximumFractionDigits: 2,
    }).format(capitalArs);
  }

  const syncRangeButtons = () => {
    for (const btn of rangeBtns) {
      btn.setAttribute(
        'aria-pressed',
        btn.dataset.historyRange === currentRange ? 'true' : 'false',
      );
    }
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

    const useEstimate = estimateCheckbox?.checked ?? false;
    const stats = data.stats;

    if (alertsEl) {
      alertsEl.replaceChildren();
      const methNote = el('div', 'fin-alert');
      methNote.dataset.tone = 'info';
      methNote.textContent =
        locale === 'en'
          ? data.usdtUsdMethodologyNoteEn
          : data.usdtUsdMethodologyNoteEs;
      alertsEl.appendChild(methNote);

      const missingParts: string[] = [];
      if (stats.missingUsdSlots > 0) {
        missingParts.push(
          locale === 'en'
            ? `${stats.missingUsdSlots} Official USD gaps`
            : `${stats.missingUsdSlots} tramos sin Dólar Oficial`,
        );
      }
      if (stats.missingUsdtArsSlots > 0) {
        missingParts.push(
          locale === 'en'
            ? `${stats.missingUsdtArsSlots} USDT/ARS gaps`
            : `${stats.missingUsdtArsSlots} tramos sin USDT/ARS`,
        );
      }
      if (stats.missingUsdtUsdSlots > 0) {
        missingParts.push(
          locale === 'en'
            ? `${stats.missingUsdtUsdSlots} USDT/USD gaps`
            : `${stats.missingUsdtUsdSlots} tramos sin USDT/USD`,
        );
      }
      if (missingParts.length > 0) {
        const warn = el('div', 'fin-alert');
        warn.dataset.tone = 'warning';
        warn.textContent = `${t.historyMissingNotice} ${missingParts.join(' · ')} (${stats.validArbitrageSlots}/${stats.totalSlots} ${
          locale === 'en' ? 'contemporaneous slots' : 'tramos contemporáneos'
        }).`;
        alertsEl.appendChild(warn);
      }
    }

    // KPIs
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

    const pctTone = (v: number | null) =>
      v === null
        ? 'neutral'
        : v > 0
          ? 'positive'
          : v < 0
            ? 'negative'
            : 'neutral';

    kpisEl.append(
      makeKpi(
        t.historyKpiAvgProfit,
        stats.avgProfitPct !== null ? formatPct(stats.avgProfitPct) : '—',
        stats.avgProfitArs !== null ? formatSignedArs(stats.avgProfitArs) : '—',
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
        stats.minProfitAt ? formatBuenosAiresDateTime(stats.minProfitAt) : '—',
        pctTone(stats.minProfitPct),
      ),
      makeKpi(
        t.historyKpiPositivePct,
        stats.positivePct !== null ? `${stats.positivePct.toFixed(1)} %` : '—',
        `${stats.positiveObservations}/${stats.validArbitrageSlots}`,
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
        `${stats.validArbitrageSlots}/${stats.totalSlots}`,
      ),
    );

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
          label: locale === 'en' ? 'Official USD (ask)' : 'Dólar Oficial (ask)',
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
      usdtUsdMeta.textContent =
        data.usdtUsdSource === 'kraken'
          ? 'Kraken OHLC (1h)'
          : data.usdtUsdSource === 'coinbase'
            ? 'Coinbase (1h)'
            : '—';
    }

    const usdtUsdSeries = [
      {
        label:
          locale === 'en'
            ? 'USDT/USD (international)'
            : 'USDT/USD (internacional)',
        color: '#fbbf24',
        values: data.series.map((p) => p.usdtUsdAsk),
      },
      ...(useEstimate && data.currentLocalSpreadRatio !== null
        ? [
            {
              label:
                locale === 'en' ? 'Est. local spread' : 'Est. spread local',
              color: '#f472b6',
              dashed: true,
              values: data.series.map((p) => p.usdtUsdEstimatedLocalAsk),
            },
          ]
        : []),
    ];

    renderMultiLineChart(usdtUsdHost, {
      locale,
      timestamps,
      series: usdtUsdSeries,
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
      pctValues: data.series.map((p) =>
        useEstimate && p.estimatedLocalProfitPct !== null
          ? p.estimatedLocalProfitPct
          : p.profitPct,
      ),
      arsValues: data.series.map((p) =>
        useEstimate && p.estimatedLocalProfitArs !== null
          ? p.estimatedLocalProfitArs
          : p.profitArs,
      ),
      estPctValues: useEstimate
        ? data.series.map((p) => p.estimatedLocalProfitPct)
        : undefined,
      formatPctVal: (v) => formatPct(v),
      formatArsVal: (v) => formatSignedArs(v),
      emptyText: t.historyNoData,
      ariaLabel: t.historyChartProfitTitle,
    });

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

      const tdArs = el(
        'td',
        'is-num',
        row.avgUsdtArsBid !== null ? formatArs(row.avgUsdtArsBid) : '—',
      );
      tdArs.dataset.label = cols[2];

      const tdGap = el(
        'td',
        'is-num',
        row.avgGapPct !== null ? formatPct(row.avgGapPct) : '—',
      );
      tdGap.dataset.label = cols[3];

      const tdAvg = el(
        'td',
        `is-num ${
          row.avgProfitPct !== null && row.avgProfitPct >= 0
            ? 'fin-profit-pos'
            : 'fin-profit-neg'
        }`,
        row.avgProfitPct !== null ? formatPct(row.avgProfitPct) : '—',
      );
      tdAvg.dataset.label = cols[4];

      const tdMax = el(
        'td',
        'is-num',
        row.maxProfitPct !== null ? formatPct(row.maxProfitPct) : '—',
      );
      tdMax.dataset.label = cols[5];

      const tdPos = el(
        'td',
        'is-num',
        row.positivePct !== null ? `${row.positivePct.toFixed(0)} %` : '—',
      );
      tdPos.dataset.label = cols[6];

      const tdCov = el(
        'td',
        'is-num',
        `${row.coveragePct.toFixed(0)} % (${row.validObservations})`,
      );
      tdCov.dataset.label = cols[7];

      tr.append(th, tdUsd, tdArs, tdGap, tdAvg, tdMax, tdPos, tdCov);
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
        range: currentRange,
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

  for (const btn of rangeBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.historyRange as HistoryRange | undefined;
      if (!next || next === currentRange) return;
      currentRange = next;
      syncRangeButtons();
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

  estimateCheckbox?.addEventListener('change', renderHistory);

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
