import { documentLocale } from '../i18n/ui';
import {
  applyNetworkOverrideToOpportunity,
  computeArbitrageOpportunities,
  evaluateSingleArbitrageRoute,
  sortCryptoQuotes,
  sortOfficialUsdQuotes,
} from '../lib/finanzas/arbitrage';
import { getNetworkDisplayLabel } from '../lib/finanzas/networks';
import {
  applyOfficialUsdUserOverrides,
  discoverSubscriptionPlans,
} from '../lib/finanzas/official-usd-rules';
import {
  formatArs,
  formatBuenosAiresDateTime,
  formatPct,
  formatRelativeAge,
  formatSignedArs,
  formatUsd,
  formatUsdt,
  parseArgentineNumber,
} from '../lib/finanzas/format';
import { getFinanzasCopy } from '../lib/finanzas/i18n';
import { sanitizeExternalUrl } from '../lib/finanzas/platforms';
import type {
  ArbitrageOpportunity,
  AvailabilityConfidence,
  CryptoQuote,
  MarketSnapshot,
  MarketStatus,
  OfficialUsdQuote,
  OfficialUsdUserOverride,
} from '../lib/finanzas/types';
import { createEntitiesController } from './finance-entities';
import { createHistoryController } from './finance-history';

const PREFS_STORAGE_KEY = 'finanzas-preferences-v1';
const AUTO_REFRESH_SECONDS = 60;

type FinanzasSection = 'mercado' | 'entidades' | 'historico';

interface UserPreferences {
  capitalArs: number;
  selectedBanks: string[] | null;
  selectedExchanges: string[] | null;
  enabledPlans: string[];
  quoteOverrides: Record<string, OfficialUsdUserOverride>;
  onlyOperableNow: boolean;
  includeP2p: boolean;
  onlyProfitable: boolean;
  includeIncompatible: boolean;
}

function loadPreferences(): UserPreferences {
  const defaults: UserPreferences = {
    capitalArs: 1_000_000,
    selectedBanks: null,
    selectedExchanges: null,
    enabledPlans: [],
    quoteOverrides: {},
    onlyOperableNow: true,
    includeP2p: true,
    onlyProfitable: false,
    includeIncompatible: false,
  };
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const overrides: Record<string, OfficialUsdUserOverride> = {};
    if (
      parsed.quoteOverrides &&
      typeof parsed.quoteOverrides === 'object' &&
      !Array.isArray(parsed.quoteOverrides)
    ) {
      for (const [k, v] of Object.entries(parsed.quoteOverrides)) {
        if (v && typeof v === 'object' && typeof v.slug === 'string') {
          overrides[k] = v;
        }
      }
    }
    return {
      capitalArs:
        typeof parsed.capitalArs === 'number' &&
        Number.isFinite(parsed.capitalArs) &&
        parsed.capitalArs >= 1000
          ? Math.min(500_000_000, parsed.capitalArs)
          : defaults.capitalArs,
      selectedBanks: Array.isArray(parsed.selectedBanks)
        ? parsed.selectedBanks.filter((v): v is string => typeof v === 'string')
        : null,
      selectedExchanges: Array.isArray(parsed.selectedExchanges)
        ? parsed.selectedExchanges.filter(
            (v): v is string => typeof v === 'string',
          )
        : null,
      enabledPlans: Array.isArray(parsed.enabledPlans)
        ? parsed.enabledPlans.filter((v): v is string => typeof v === 'string')
        : defaults.enabledPlans,
      quoteOverrides: overrides,
      onlyOperableNow:
        typeof parsed.onlyOperableNow === 'boolean'
          ? parsed.onlyOperableNow
          : defaults.onlyOperableNow,
      includeP2p:
        typeof parsed.includeP2p === 'boolean'
          ? parsed.includeP2p
          : defaults.includeP2p,
      onlyProfitable:
        typeof parsed.onlyProfitable === 'boolean'
          ? parsed.onlyProfitable
          : defaults.onlyProfitable,
      includeIncompatible:
        typeof parsed.includeIncompatible === 'boolean'
          ? parsed.includeIncompatible
          : defaults.includeIncompatible,
    };
  } catch {
    return defaults;
  }
}

function savePreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* Storage opcional. */
  }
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

function createBadge(
  label: string,
  tone: 'neutral' | 'positive' | 'warning' | 'negative' | 'accent' = 'neutral',
): HTMLSpanElement {
  const badge = el('span', 'fin-badge', label);
  if (tone !== 'neutral') {
    badge.dataset.tone = tone;
  }
  return badge;
}

function createPlatformLink(name: string, rawUrl: string | null): HTMLElement {
  const safeUrl = sanitizeExternalUrl(rawUrl);
  if (!safeUrl) {
    return el('span', undefined, name);
  }
  const anchor = el('a', 'fin-ext-link', name);
  anchor.href = safeUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function describeCryptoTransfer(
  opp: ArbitrageOpportunity,
  isEn: boolean,
): string {
  switch (opp.cryptoTransferType) {
    case 'same_platform':
      return isEn ? 'Same platform · $0 fee' : 'Misma plataforma · $0 retiro';
    case 'internal':
      return isEn
        ? 'Internal transfer · $0 fee'
        : 'Transferencia interna · $0 retiro';
    case 'onchain': {
      const label = opp.transferNetwork
        ? getNetworkDisplayLabel(opp.transferNetwork)
        : 'On-chain';
      const base = opp.isTransferBonified
        ? isEn
          ? `${label} · Fee-free ($0)`
          : `Red ${label} · Bonificada ($ 0)`
        : isEn
          ? `${label} · -${formatUsdt(opp.totalTransferFeeUsdt, 2)}`
          : `Red ${label} · -${formatUsdt(opp.totalTransferFeeUsdt, 2)}`;
      return opp.isTransferVerified
        ? base
        : `${base} · ${isEn ? 'Unverified' : 'No verificada'}`;
    }
    default:
      return isEn ? 'No common verified network' : 'Sin red común verificada';
  }
}

function describeUsdDeposit(opp: ArbitrageOpportunity, isEn: boolean): string {
  if (opp.usdTransferCompatibility === 'direct') {
    return isEn
      ? 'Local USD bank transfer (CBU/CA)'
      : 'Transferencia USD local (CBU/CA)';
  }
  if (opp.usdTransferCompatibility === 'p2p') {
    return isEn ? 'USD funding via P2P' : 'Fondeo USD vía P2P';
  }
  return isEn
    ? 'International wire (non-CBU)'
    : 'Transferencia internacional (no CBU)';
}

export function initializeFinanceDashboard(): void {
  const locale = documentLocale();
  const isEn = locale === 'en';
  const copy = getFinanzasCopy(locale);

  const livePill = document.getElementById('fin-live-pill');
  const statusText = document.getElementById('fin-status-text');
  const updatedAtEl = document.getElementById('fin-updated-at');
  const countdownEl = document.getElementById('fin-countdown');
  const refreshBtn = document.getElementById(
    'fin-refresh-btn',
  ) as HTMLButtonElement | null;
  const logoutBtn = document.getElementById(
    'fin-logout-btn',
  ) as HTMLButtonElement | null;
  const alertsEl = document.getElementById('fin-alerts');
  const volumeInfoEl = document.getElementById('fin-volume-info');

  const sectionTriggers = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-fin-section]'),
  );
  const sectionPanels = Array.from(
    document.querySelectorAll<HTMLElement>('[data-fin-panel]'),
  );

  const capitalInput = document.getElementById(
    'fin-capital-input',
  ) as HTMLInputElement | null;
  const presetBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-capital-preset]'),
  );
  const filterOperable = document.getElementById(
    'fin-filter-operable',
  ) as HTMLInputElement | null;
  const filterP2p = document.getElementById(
    'fin-filter-p2p',
  ) as HTMLInputElement | null;
  const filterProfitable = document.getElementById(
    'fin-filter-profitable',
  ) as HTMLInputElement | null;
  const filterIncompatible = document.getElementById(
    'fin-filter-incompatible',
  ) as HTMLInputElement | null;

  const banksListEl = document.getElementById('fin-banks-list');
  const exchangesListEl = document.getElementById('fin-exchanges-list');
  const plansListEl = document.getElementById('fin-plans-list');
  const platformsSummaryEl = document.getElementById('fin-platforms-summary');
  const overrideEntityEl = document.getElementById(
    'fin-override-entity',
  ) as HTMLSelectElement | null;
  const overrideAskEl = document.getElementById(
    'fin-override-ask',
  ) as HTMLInputElement | null;
  const overrideStatusEl = document.getElementById(
    'fin-override-status',
  ) as HTMLSelectElement | null;
  const overrideNoteEl = document.getElementById(
    'fin-override-note',
  ) as HTMLInputElement | null;
  const overrideNormalTierEl = document.getElementById(
    'fin-override-normal-tier',
  ) as HTMLInputElement | null;
  const overrideApplyBtn = document.getElementById('fin-override-apply');
  const overridesSummaryEl = document.getElementById('fin-overrides-summary');
  const overridesActiveEl = document.getElementById('fin-overrides-active');
  const selectAllBtn = document.getElementById('fin-platforms-all');
  const selectArBtn = document.getElementById('fin-platforms-ar');
  const selectNoneBtn = document.getElementById('fin-platforms-none');

  const bestTitleEl = document.getElementById('fin-best-title');
  const bestContainer = document.getElementById('fin-best-container');
  const bestSubtitle = document.getElementById('fin-best-subtitle');
  const backToBestBtn = document.getElementById(
    'fin-back-to-best-btn',
  ) as HTMLButtonElement | null;
  const oppsContainer = document.getElementById('fin-opps-container');
  const oppsCountEl = document.getElementById('fin-opps-count');

  const tableOficialEl = document.getElementById('fin-table-oficial');
  const tableUsdtUsdEl = document.getElementById('fin-table-usdt-usd');
  const tableUsdtArsEl = document.getElementById('fin-table-usdt-ars');

  const manualLoadBestBtn = document.getElementById(
    'fin-manual-load-best',
  ) as HTMLButtonElement | null;
  const manualCapitalEl = document.getElementById(
    'fin-manual-capital',
  ) as HTMLInputElement | null;
  const manualBankEl = document.getElementById(
    'fin-manual-bank',
  ) as HTMLSelectElement | null;
  const manualBuyEl = document.getElementById(
    'fin-manual-buy',
  ) as HTMLSelectElement | null;
  const manualNetworkEl = document.getElementById(
    'fin-manual-network',
  ) as HTMLSelectElement | null;
  const manualSellEl = document.getElementById(
    'fin-manual-sell',
  ) as HTMLSelectElement | null;
  const manualResultEl = document.getElementById('fin-manual-result');

  const bestPriceBtn = document.getElementById(
    'fin-markets-best-price',
  ) as HTMLButtonElement | null;
  const marketTabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-market-tab]'),
  );
  const marketPanels = Array.from(
    document.querySelectorAll<HTMLElement>('[data-market-panel]'),
  );

  if (
    !livePill ||
    !statusText ||
    !updatedAtEl ||
    !countdownEl ||
    !refreshBtn ||
    !logoutBtn ||
    !alertsEl ||
    !capitalInput ||
    !filterOperable ||
    !filterP2p ||
    !filterProfitable ||
    !filterIncompatible ||
    !bestContainer ||
    !oppsContainer ||
    !tableOficialEl ||
    !tableUsdtUsdEl ||
    !tableUsdtArsEl
  ) {
    return;
  }

  let prefs = loadPreferences();
  let snapshot: MarketSnapshot | null = null;
  let allComputedOpportunities: ArbitrageOpportunity[] = [];
  let opportunities: ArbitrageOpportunity[] = [];
  let selectedOpportunityId: string | null = null;
  const selectedNetworkByOppId = new Map<string, string>();
  let manualBankSlug: string | null = null;
  let manualBuySlug: string | null = null;
  let manualSellSlug: string | null = null;
  let manualNetworkId: string | null = null;
  let manualCapitalArs = prefs.capitalArs;
  let manualCustomCapital = false;
  let activeSection: FinanzasSection = 'mercado';
  let sortMarketsByBestPrice = false;
  let isLoading = false;
  let nextRefreshAtMs = Date.now() + AUTO_REFRESH_SECONDS * 1000;
  let lastFetchCompletedAt = 0;
  let capitalDebounceTimer: number | null = null;
  let activeFetchController: AbortController | null = null;

  const entitiesController = createEntitiesController({
    locale,
    getSelectedPlatforms: () => ({
      selectedBanks: prefs.selectedBanks,
      selectedExchanges: prefs.selectedExchanges,
    }),
    onAddEntityPlatforms: (bankSlugs, exchangeSlugs) => {
      let changed = false;
      if (prefs.selectedBanks !== null && bankSlugs.length > 0) {
        const next = new Set(prefs.selectedBanks);
        for (const s of bankSlugs) {
          if (!next.has(s)) {
            next.add(s);
            changed = true;
          }
        }
        prefs.selectedBanks = Array.from(next);
      }
      if (prefs.selectedExchanges !== null && exchangeSlugs.length > 0) {
        const next = new Set(prefs.selectedExchanges);
        for (const s of exchangeSlugs) {
          if (!next.has(s)) {
            next.add(s);
            changed = true;
          }
        }
        prefs.selectedExchanges = Array.from(next);
      }
      if (changed) {
        savePreferences(prefs);
        if (snapshot) buildPlatformSelectors(snapshot);
        entitiesController.syncSelectedPlatforms(
          prefs.selectedBanks,
          prefs.selectedExchanges,
        );
        recomputeAndRender();
      }
    },
  });

  const historyController = createHistoryController({
    locale,
    initialCapitalArs: prefs.capitalArs,
  });

  // Sincronizar UI inicial desde preferencias
  capitalInput.value = new Intl.NumberFormat('es-AR', {
    maximumFractionDigits: 2,
  }).format(prefs.capitalArs);
  if (manualCapitalEl) {
    manualCapitalEl.value = capitalInput.value;
  }
  filterOperable.checked = prefs.onlyOperableNow;
  filterP2p.checked = prefs.includeP2p;
  filterProfitable.checked = prefs.onlyProfitable;
  filterIncompatible.checked = prefs.includeIncompatible;

  function syncPresetButtons() {
    for (const btn of presetBtns) {
      const value = Number(btn.dataset.capitalPreset);
      btn.setAttribute(
        'aria-pressed',
        value === prefs.capitalArs ? 'true' : 'false',
      );
    }
  }
  syncPresetButtons();

  function switchSection(section: FinanzasSection, pushQuery = true) {
    activeSection = section;
    for (const btn of sectionTriggers) {
      if (btn.dataset.finSection === section) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    }
    for (const panel of sectionPanels) {
      if (panel.dataset.finPanel === section) {
        panel.removeAttribute('hidden');
      } else {
        panel.setAttribute('hidden', '');
      }
    }

    if (pushQuery) {
      const url = new URL(window.location.href);
      if (section === 'mercado') url.searchParams.delete('seccion');
      else url.searchParams.set('seccion', section);
      window.history.replaceState(null, '', url.pathname + url.search);
    }

    // Actualizar enlaces ES / EN para conservar la sección activa
    document
      .querySelectorAll<HTMLAnchorElement>('.language-switch a')
      .forEach((link) => {
        const href = link.getAttribute('href');
        if (!href) return;
        const basePath = href.split('?')[0];
        link.setAttribute(
          'href',
          section === 'mercado' ? basePath : `${basePath}?seccion=${section}`,
        );
      });

    if (section === 'entidades') {
      void entitiesController.ensureLoaded();
    } else if (section === 'historico') {
      void historyController.ensureLoaded();
    }
  }

  for (const btn of sectionTriggers) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.finSection as FinanzasSection | undefined;
      if (
        target === 'mercado' ||
        target === 'entidades' ||
        target === 'historico'
      ) {
        switchSection(target, true);
      }
    });
  }

  const initialSectionParam = new URL(window.location.href).searchParams.get(
    'seccion',
  );
  if (
    initialSectionParam === 'entidades' ||
    initialSectionParam === 'historico'
  ) {
    switchSection(initialSectionParam, false);
  } else if (initialSectionParam === 'estadisticas') {
    switchSection('historico', false);
  }

  function getStatusBadgeInfo(status: MarketStatus): {
    label: string;
    tone: 'positive' | 'warning' | 'negative' | 'accent';
  } {
    switch (status) {
      case 'open':
        return { label: copy.statusOpenLabel, tone: 'positive' };
      case 'maintenance':
        return { label: copy.statusMaintenanceLabel, tone: 'warning' };
      case 'holiday':
        return { label: copy.statusHolidayLabel, tone: 'warning' };
      case 'temporary_closure':
        return { label: copy.statusTempClosedLabel, tone: 'negative' };
      default:
        return { label: copy.statusClosedLabel, tone: 'warning' };
    }
  }

  function getConfidenceBadgeInfo(
    confidence: AvailabilityConfidence | undefined,
  ): {
    label: string;
    tone: 'positive' | 'accent' | 'warning' | 'neutral';
  } {
    if (confidence === 'confirmed') {
      return { label: copy.confidenceConfirmed, tone: 'positive' };
    }
    if (confidence === 'estimated') {
      return { label: copy.confidenceEstimated, tone: 'accent' };
    }
    return { label: copy.confidenceUnverified, tone: 'warning' };
  }

  function getEffectiveOfficialUsd(
    current: MarketSnapshot,
  ): OfficialUsdQuote[] {
    return applyOfficialUsdUserOverrides(
      current.officialUsd,
      prefs.quoteOverrides,
    );
  }

  function setStatus(
    state: 'live' | 'loading' | 'warning' | 'error',
    label: string,
  ) {
    livePill!.dataset.state = state;
    statusText!.textContent = label;
  }

  function renderAlerts(current: MarketSnapshot | null, fetchError?: string) {
    alertsEl!.replaceChildren();
    if (fetchError) {
      const box = el('div', 'fin-alert');
      box.dataset.tone = 'error';
      box.setAttribute('role', 'alert');
      box.textContent = fetchError;
      alertsEl!.appendChild(box);
      return;
    }
    if (!current) return;

    const failedSources: string[] = [];
    const fallbackSources: string[] = [];

    const labels: Array<[keyof MarketSnapshot['sources'], string]> = [
      ['comparadolar', 'ComparaDólar (/usd)'],
      ['usdtUsd', 'CriptoYa (USDT/USD)'],
      ['usdtArs', 'CriptoYa (USDT/ARS)'],
      ['fees', 'CriptoYa (/api/fees)'],
    ];

    for (const [key, label] of labels) {
      const health = current.sources[key];
      if (!health.ok) failedSources.push(label);
      else if (health.status === 'stale-fallback') fallbackSources.push(label);
    }

    if (failedSources.length > 0) {
      const box = el('div', 'fin-alert');
      box.dataset.tone = 'error';
      box.setAttribute('role', 'alert');
      box.textContent = isEn
        ? `Failed to fetch quotes from: ${failedSources.join(', ')}.`
        : `No se pudieron obtener datos de: ${failedSources.join(', ')}.`;
      alertsEl!.appendChild(box);
    }

    if (fallbackSources.length > 0) {
      const box = el('div', 'fin-alert');
      box.dataset.tone = 'warning';
      box.textContent = isEn
        ? `Showing recent cached fallback due to upstream delay: ${fallbackSources.join(', ')}.`
        : `Mostrando respaldo en caché reciente por demora en: ${fallbackSources.join(', ')}.`;
      alertsEl!.appendChild(box);
    }

    const effectiveBanks = getEffectiveOfficialUsd(current);
    const unavailableBanks = effectiveBanks.filter(
      (q) => q.marketStatus !== 'open',
    ).length;
    const staleCount =
      effectiveBanks.filter((q) => q.isStale).length +
      current.usdtUsd.filter((q) => q.hasLiquidity && q.isStale).length +
      current.usdtArs.filter((q) => q.hasLiquidity && q.isStale).length;

    if (current.todayHoliday) {
      const holidayBox = el('div', 'fin-alert');
      holidayBox.dataset.tone = 'info';
      holidayBox.textContent = isEn
        ? `Argentine national holiday today (${current.todayHoliday.name}): traditional banks closed.`
        : `Feriado nacional hoy en Argentina (${current.todayHoliday.name}): bancos tradicionales sin operatoria oficial.`;
      alertsEl!.appendChild(holidayBox);
    }

    if (unavailableBanks > 0 || staleCount > 0) {
      const box = el('div', 'fin-alert');
      box.dataset.tone = 'info';
      const parts: string[] = [];
      if (unavailableBanks > 0) {
        parts.push(
          isEn
            ? `${unavailableBanks} entities closed or in maintenance (Buenos Aires time)`
            : `${unavailableBanks} entidades cerradas o en mantenimiento (hora Buenos Aires)`,
        );
      }
      if (staleCount > 0) {
        parts.push(
          isEn
            ? `${staleCount} stale quotes (> 15 min)`
            : `${staleCount} cotizaciones desactualizadas (> 15 min)`,
        );
      }
      box.textContent = `${parts.join(' · ')}.`;
      alertsEl!.appendChild(box);
    }
  }

  function buildPlatformSelectors(current: MarketSnapshot) {
    if (!banksListEl || !exchangesListEl) return;

    const existingBanks = new Set(current.officialUsd.map((b) => b.slug));
    const exchangeMap = new Map<string, string>();
    for (const q of [...current.usdtUsd, ...current.usdtArs]) {
      if (q.hasLiquidity && !exchangeMap.has(q.slug)) {
        exchangeMap.set(q.slug, q.name);
      }
    }

    const activeBanks =
      prefs.selectedBanks === null
        ? existingBanks
        : new Set(prefs.selectedBanks);
    const activeExchanges =
      prefs.selectedExchanges === null
        ? new Set(exchangeMap.keys())
        : new Set(prefs.selectedExchanges);

    banksListEl.replaceChildren();
    for (const bank of current.officialUsd) {
      const label = el('label', 'fin-platform-item');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = bank.slug;
      checkbox.checked = activeBanks.has(bank.slug);
      checkbox.dataset.platformKind = 'bank';
      checkbox.addEventListener('change', handlePlatformToggle);
      const span = el('span', undefined, bank.name);
      label.append(checkbox, span);
      banksListEl.appendChild(label);
    }

    exchangesListEl.replaceChildren();
    const sortedExchanges = Array.from(exchangeMap.entries()).sort((a, b) =>
      a[1].localeCompare(b[1], 'es-AR'),
    );
    for (const [slug, name] of sortedExchanges) {
      const label = el('label', 'fin-platform-item');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = slug;
      checkbox.checked = activeExchanges.has(slug);
      checkbox.dataset.platformKind = 'exchange';
      checkbox.addEventListener('change', handlePlatformToggle);
      const span = el('span', undefined, name);
      label.append(checkbox, span);
      exchangesListEl.appendChild(label);
    }

    updatePlatformsSummary(
      current.officialUsd.length,
      sortedExchanges.length,
      activeBanks.size,
      activeExchanges.size,
    );

    if (plansListEl) {
      plansListEl.replaceChildren();
      const plans = discoverSubscriptionPlans(current.officialUsd);
      for (const plan of plans) {
        const label = el('label', 'fin-platform-item');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = plan.id;
        checkbox.checked = prefs.enabledPlans.includes(plan.id);
        checkbox.dataset.planId = plan.id;
        checkbox.addEventListener('change', () => {
          const next = new Set(prefs.enabledPlans);
          if (checkbox.checked) next.add(plan.id);
          else next.delete(plan.id);
          prefs.enabledPlans = Array.from(next);
          savePreferences(prefs);
          renderMarketTables();
          recomputeAndRender();
        });
        label.append(
          checkbox,
          el('span', undefined, isEn ? plan.labelEn : plan.labelEs),
        );
        plansListEl.appendChild(label);
      }
    }

    if (overrideEntityEl) {
      const prevVal = overrideEntityEl.value;
      overrideEntityEl.replaceChildren();
      for (const bank of current.officialUsd) {
        const opt = document.createElement('option');
        opt.value = bank.slug;
        opt.textContent = `${bank.name} (${formatArs(bank.ask)})`;
        overrideEntityEl.appendChild(opt);
      }
      if (prevVal && existingBanks.has(prevVal)) {
        overrideEntityEl.value = prevVal;
      }
    }

    renderActiveOverrides(current);
  }

  function renderActiveOverrides(current: MarketSnapshot | null) {
    const entries = Object.values(prefs.quoteOverrides);
    if (overridesSummaryEl) {
      overridesSummaryEl.textContent =
        entries.length === 0
          ? copy.overridesSummaryCountNone
          : isEn
            ? `${entries.length} active override(s)`
            : `${entries.length} corrección(es) activa(s)`;
    }
    if (!overridesActiveEl) return;
    overridesActiveEl.replaceChildren();
    for (const ov of entries) {
      const bankName =
        current?.officialUsd.find((b) => b.slug === ov.slug)?.name ?? ov.slug;
      const chip = el('div', 'fin-override-pill');
      const parts: string[] = [bankName];
      if (typeof ov.ask === 'number' && ov.ask > 0) {
        parts.push(formatArs(ov.ask));
      }
      if (ov.forcedStatus && ov.forcedStatus !== 'auto') {
        const statusInfo = getStatusBadgeInfo(
          ov.forcedStatus === 'temporary_closure'
            ? 'temporary_closure'
            : ov.forcedStatus,
        );
        parts.push(statusInfo.label);
      }
      if (ov.note) parts.push(ov.note);
      chip.appendChild(el('span', 'fin-num', parts.join(' · ')));

      const removeBtn = el(
        'button',
        'fin-btn fin-btn-sm',
        copy.overrideRemoveBtn,
      );
      removeBtn.type = 'button';
      removeBtn.addEventListener('click', () => {
        delete prefs.quoteOverrides[ov.slug];
        savePreferences(prefs);
        if (snapshot) {
          renderAlerts(snapshot);
          renderMarketTables();
          recomputeAndRender();
          renderActiveOverrides(snapshot);
        }
      });
      chip.appendChild(removeBtn);
      overridesActiveEl.appendChild(chip);
    }
  }

  function updatePlatformsSummary(
    totalBanks: number,
    totalExchanges: number,
    selectedBanksCount: number,
    selectedExchangesCount: number,
  ) {
    if (!platformsSummaryEl) return;
    if (prefs.selectedBanks === null && prefs.selectedExchanges === null) {
      platformsSummaryEl.textContent = isEn
        ? `All enabled (${totalBanks} banks · ${totalExchanges} exchanges)`
        : `Todas habilitadas (${totalBanks} bancos · ${totalExchanges} exchanges)`;
      return;
    }
    platformsSummaryEl.textContent = isEn
      ? `${selectedBanksCount}/${totalBanks} banks · ${selectedExchangesCount}/${totalExchanges} exchanges`
      : `${selectedBanksCount}/${totalBanks} bancos · ${selectedExchangesCount}/${totalExchanges} exchanges`;
  }

  function handlePlatformToggle() {
    if (!banksListEl || !exchangesListEl || !snapshot) return;
    const bankBoxes = Array.from(
      banksListEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    );
    const exchangeBoxes = Array.from(
      exchangesListEl.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]',
      ),
    );
    const checkedBanks = bankBoxes.filter((c) => c.checked).map((c) => c.value);
    const checkedExchanges = exchangeBoxes
      .filter((c) => c.checked)
      .map((c) => c.value);

    prefs.selectedBanks =
      checkedBanks.length === bankBoxes.length ? null : checkedBanks;
    prefs.selectedExchanges =
      checkedExchanges.length === exchangeBoxes.length
        ? null
        : checkedExchanges;
    savePreferences(prefs);
    updatePlatformsSummary(
      bankBoxes.length,
      exchangeBoxes.length,
      checkedBanks.length,
      checkedExchanges.length,
    );
    entitiesController.syncSelectedPlatforms(
      prefs.selectedBanks,
      prefs.selectedExchanges,
    );
    recomputeAndRender();
  }

  function renderRouteDetailCard(
    container: HTMLElement,
    opp: ArbitrageOpportunity,
    onSelectNetwork: (networkId: string) => void,
  ) {
    container.replaceChildren();

    const kpis = el('div', 'fin-kpis');

    const kpiProfit = el('div', 'fin-kpi');
    kpiProfit.dataset.tone =
      opp.netProfitArs > 0
        ? 'positive'
        : opp.netProfitArs < 0
          ? 'negative'
          : 'neutral';
    kpiProfit.append(
      el(
        'span',
        'fin-kpi-label',
        isEn ? 'Estimated net profit' : 'Ganancia neta estimada',
      ),
      el('strong', 'fin-kpi-value', formatSignedArs(opp.netProfitArs)),
      el(
        'span',
        'fin-kpi-sub',
        `${isEn ? 'Return' : 'Rentabilidad'}: ${formatPct(opp.profitPct)}`,
      ),
    );

    const kpiFinal = el('div', 'fin-kpi');
    kpiFinal.append(
      el(
        'span',
        'fin-kpi-label',
        isEn ? 'Estimated final ARS' : 'Capital final estimado',
      ),
      el('strong', 'fin-kpi-value', formatArs(opp.finalArs)),
      el(
        'span',
        'fin-kpi-sub',
        `${isEn ? 'Initial capital' : 'Capital inicial'}: ${formatArs(opp.capitalArs)}`,
      ),
    );

    const kpiVolume = el('div', 'fin-kpi');
    kpiVolume.append(
      el(
        'span',
        'fin-kpi-label',
        isEn ? 'Intermediate conversion' : 'Conversión intermedia',
      ),
      el('strong', 'fin-kpi-value', formatUsdt(opp.usdtNet, 2)),
      el(
        'span',
        'fin-kpi-sub',
        `${isEn ? 'USD acquired' : 'USD adquiridos'}: ${formatUsd(opp.usdAcquired, 2)}`,
      ),
    );

    const kpiCosts = el('div', 'fin-kpi');
    kpiCosts.append(
      el(
        'span',
        'fin-kpi-label',
        isEn
          ? 'Additional costs (transfer)'
          : 'Costos adicionales (transferencia)',
      ),
      el('strong', 'fin-kpi-value', formatArs(opp.additionalCostsArs)),
      el(
        'span',
        'fin-kpi-sub',
        opp.cryptoTransferType === 'onchain'
          ? `${formatUsdt(opp.totalTransferFeeUsdt, 2)} · ${formatPct(opp.transferFeePctOfCapital, false)} ${copy.networksCapitalPctLabel} · ${getNetworkDisplayLabel(opp.transferNetwork ?? '')}${
              opp.isTransferBonified
                ? ` (${copy.networksBonifiedBadge})`
                : !opp.isTransferVerified
                  ? ` (${copy.networksUnverifiedBadge})`
                  : ''
            }`
          : isEn
            ? `Trading included in totalAsk/totalBid (~${formatArs(opp.includedTradingFeesEstArs)})`
            : `Trading ya incluido en totalAsk/totalBid (~${formatArs(opp.includedTradingFeesEstArs)})`,
      ),
    );

    kpis.append(kpiProfit, kpiFinal, kpiVolume, kpiCosts);

    const route = el('div', 'fin-route');

    const step1 = el('article', 'fin-step');
    const step1Title = el('div', 'fin-step-title');
    const step1Badges = el('span', 'fin-step-badges');
    const step1Status = getStatusBadgeInfo(opp.bank.marketStatus);
    step1Badges.appendChild(
      createBadge(
        opp.bank.marketStatus === 'open'
          ? opp.bank.hoursLabel
          : step1Status.label,
        step1Status.tone,
      ),
    );
    if (opp.bank.quoteTier === 'subscription') {
      step1Badges.appendChild(
        createBadge(
          (isEn ? opp.bank.tierLabelEn : opp.bank.tierLabelEs) ??
            copy.tierSubBadge,
          'accent',
        ),
      );
    } else if (opp.bank.quoteTier === 'promotional') {
      step1Badges.appendChild(createBadge(copy.tierPromoBadge, 'warning'));
    }
    if (opp.bank.availabilityConfidence) {
      const confInfo = getConfidenceBadgeInfo(opp.bank.availabilityConfidence);
      step1Badges.appendChild(createBadge(confInfo.label, confInfo.tone));
    }
    step1Title.append(
      createPlatformLink(opp.bank.name, opp.bank.url),
      step1Badges,
    );
    step1.append(
      el(
        'span',
        'fin-step-eyebrow',
        isEn ? '1 · ARS → Official USD' : '1 · ARS → USD Oficial',
      ),
      step1Title,
      el(
        'span',
        'fin-step-detail',
        `${isEn ? 'Buy USD (ask)' : 'Compra USD (ask)'}: ${formatArs(opp.bank.ask)}`,
      ),
      ...(opp.bank.verificationSource
        ? [
            el(
              'span',
              'fin-quote-meta-sub',
              `${copy.verificationPrefix}${
                opp.bank.verifiedAt ? ` ${opp.bank.verifiedAt}` : ''
              } · ${opp.bank.verificationSource}`,
            ),
          ]
        : []),
      el('span', 'fin-step-output', formatUsd(opp.usdAcquired, 2)),
    );

    const conn1 = el('div', 'fin-connector');
    conn1.append(
      el('span', 'fin-connector-arrow', '→'),
      el('span', undefined, describeUsdDeposit(opp, isEn)),
    );

    const step2 = el('article', 'fin-step');
    const step2Title = el('div', 'fin-step-title');
    step2Title.append(
      createPlatformLink(opp.buyUsdt.name, opp.buyUsdt.url),
      createBadge(
        opp.buyUsdt.isStale
          ? isEn
            ? 'Stale'
            : 'Desactualizada'
          : isEn
            ? 'Fresh'
            : 'Vigente',
        opp.buyUsdt.isStale ? 'warning' : 'accent',
      ),
    );
    step2.append(
      el('span', 'fin-step-eyebrow', '2 · USD → USDT'),
      step2Title,
      el(
        'span',
        'fin-step-detail',
        `totalAsk: US$ ${opp.buyUsdt.totalAsk.toFixed(4)} / USDT`,
      ),
      el('span', 'fin-step-output', formatUsdt(opp.usdtAcquiredGross, 2)),
    );

    const conn2 = el('div', 'fin-connector');
    conn2.append(
      el('span', 'fin-connector-arrow', '→'),
      el('span', undefined, describeCryptoTransfer(opp, isEn)),
    );

    const step3 = el('article', 'fin-step');
    const step3Title = el('div', 'fin-step-title');
    step3Title.append(
      createPlatformLink(opp.sellUsdt.name, opp.sellUsdt.url),
      createBadge(
        opp.sellUsdt.arsWithdrawMethod === 'p2p' ? 'P2P' : 'CVU/CBU',
        opp.sellUsdt.arsWithdrawMethod === 'p2p' ? 'warning' : 'positive',
      ),
    );
    step3.append(
      el('span', 'fin-step-eyebrow', '3 · USDT → ARS'),
      step3Title,
      el(
        'span',
        'fin-step-detail',
        `totalBid: ${formatArs(opp.sellUsdt.totalBid)} / USDT`,
      ),
      el('span', 'fin-step-output', formatArs(opp.finalArs)),
    );

    route.append(step1, conn1, step2, conn2, step3);
    container.append(kpis, route);

    if (
      opp.cryptoTransferType === 'onchain' &&
      opp.availableNetworks.length > 0
    ) {
      const panel = el('section', 'fin-networks-panel');
      panel.setAttribute('aria-label', copy.networksPanelTitle);

      const panelHead = el('div', 'fin-networks-head');
      panelHead.appendChild(
        el('h3', 'fin-networks-title', copy.networksPanelTitle),
      );

      const feesTs =
        opp.transferFeeUpdatedAt ?? snapshot?.sources.fees.updatedAt ?? null;
      if (feesTs) {
        panelHead.appendChild(
          el(
            'span',
            'fin-networks-updated fin-num',
            `${copy.networksFeesUpdatedPrefix} ${formatBuenosAiresDateTime(feesTs)}`,
          ),
        );
      }

      const grid = el('div', 'fin-networks-grid');
      grid.setAttribute('role', 'group');
      grid.setAttribute('aria-label', copy.networksPanelTitle);

      opp.availableNetworks.forEach((netOpt, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fin-network-option';
        btn.dataset.networkId = netOpt.network;
        const isSelected = opp.transferNetwork === netOpt.network;
        btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

        const topRow = el('div', 'fin-network-option-top');
        topRow.appendChild(el('span', 'fin-network-name', netOpt.label));

        const badges = el('span', 'fin-network-badges');
        if (netOpt.isBonified) {
          badges.appendChild(
            createBadge(copy.networksBonifiedBadge, 'positive'),
          );
        }
        if (index === 0 && netOpt.verified && netOpt.meetsMinimums) {
          badges.appendChild(createBadge(copy.networksCheapestBadge, 'accent'));
        }
        if (netOpt.requiresMemo) {
          badges.appendChild(createBadge(copy.networksMemoBadge, 'warning'));
        }
        if (!netOpt.verified) {
          badges.appendChild(
            createBadge(copy.networksUnverifiedBadge, 'warning'),
          );
        }
        if (!netOpt.meetsMinimums) {
          badges.appendChild(
            createBadge(copy.networksBelowMinBadge, 'negative'),
          );
        }
        topRow.appendChild(badges);

        const costText =
          netOpt.withdrawFeeUsdt === null
            ? copy.networksUnverifiedBadge
            : `${formatUsdt(netOpt.totalFeeUsdt, 2)} · ${formatArs(netOpt.feeArs)} · ${formatPct(netOpt.feeCapitalPct, false)} ${copy.networksCapitalPctLabel}`;
        const costRow = el('div', 'fin-network-option-cost fin-num', costText);

        btn.append(topRow, costRow);

        const subParts: string[] = [];
        if (netOpt.depositFeeUsdt > 0 && netOpt.withdrawFeeUsdt !== null) {
          subParts.push(
            `${copy.networksWithdrawLabel} ${formatUsdt(netOpt.withdrawFeeUsdt, 2)} + ${copy.networksDepositLabel} ${formatUsdt(netOpt.depositFeeUsdt, 2)}`,
          );
        }
        if (netOpt.minWithdrawUsdt !== null || netOpt.minDepositUsdt !== null) {
          const wMin =
            netOpt.minWithdrawUsdt !== null
              ? formatUsdt(netOpt.minWithdrawUsdt, 2)
              : '—';
          const dMin =
            netOpt.minDepositUsdt !== null
              ? formatUsdt(netOpt.minDepositUsdt, 2)
              : '—';
          subParts.push(`${copy.networksMinLabel} ${wMin} / ${dMin}`);
        }
        if (subParts.length > 0) {
          btn.appendChild(
            el('div', 'fin-network-option-sub fin-num', subParts.join(' · ')),
          );
        }

        btn.addEventListener('click', () => {
          onSelectNetwork(netOpt.network);
        });

        grid.appendChild(btn);
      });

      panel.append(panelHead, grid);

      if (opp.transferRequiresMemo) {
        const memoText = isEn
          ? (opp.transferMemoNoteEn ??
            `${getNetworkDisplayLabel(opp.transferNetwork ?? '')} requires a MEMO/tag on custodial transfers.`)
          : (opp.transferMemoNoteEs ??
            `La red ${getNetworkDisplayLabel(opp.transferNetwork ?? '')} requiere MEMO/comentario obligatorio en plataformas custodiales.`);
        const memoBox = el('div', 'fin-memo-notice', memoText);
        memoBox.setAttribute('role', 'note');
        panel.appendChild(memoBox);
      }

      container.appendChild(panel);
    }

    if (opp.warnings.length > 0) {
      const warningsRow = el('div', 'fin-warnings-row');
      for (const warn of opp.warnings) {
        warningsRow.appendChild(createBadge(warn, 'warning'));
      }
      container.appendChild(warningsRow);
    }
  }

  function renderBestOpportunity() {
    bestContainer!.replaceChildren();

    if (!snapshot) {
      if (bestTitleEl) {
        bestTitleEl.textContent = copy.bestTitle;
      }
      if (bestSubtitle) {
        bestSubtitle.textContent = copy.bestSubDefault;
      }
      if (backToBestBtn) {
        backToBestBtn.hidden = true;
      }
      if (isLoading) {
        const sk = el('div', 'fin-skeleton');
        sk.setAttribute('aria-hidden', 'true');
        bestContainer!.appendChild(sk);
      } else {
        const empty = el('div', 'fin-empty');
        empty.appendChild(
          el(
            'p',
            undefined,
            isEn
              ? 'No data available to evaluate arbitrage.'
              : 'Sin datos disponibles para evaluar arbitraje.',
          ),
        );
        bestContainer!.appendChild(empty);
      }
      return;
    }

    const activeOpp =
      (selectedOpportunityId
        ? (opportunities.find((o) => o.id === selectedOpportunityId) ??
          allComputedOpportunities.find((o) => o.id === selectedOpportunityId))
        : null) ??
      opportunities[0] ??
      null;

    if (!activeOpp) {
      if (bestTitleEl) {
        bestTitleEl.textContent = copy.bestTitle;
      }
      if (bestSubtitle) {
        bestSubtitle.textContent = copy.bestSubEmpty;
      }
      if (backToBestBtn) {
        backToBestBtn.hidden = true;
      }
      const empty = el('div', 'fin-empty');
      empty.appendChild(
        el(
          'p',
          undefined,
          isEn
            ? 'No opportunities available for the selected filters.'
            : 'No se encontraron oportunidades disponibles para la combinación seleccionada.',
        ),
      );
      empty.appendChild(
        el(
          'p',
          'fin-hint',
          isEn
            ? 'Try enabling more platforms, turning off "Profitable only", or including closed banks to test a theoretical scenario.'
            : 'Probá habilitar más plataformas, desactivar "Solo rentables" o incluir bancos fuera de horario si estás evaluando un escenario teórico.',
        ),
      );
      bestContainer!.appendChild(empty);
      return;
    }

    const topOpp = opportunities[0] ?? null;
    const isTopBest = Boolean(topOpp && activeOpp.id === topOpp.id);

    if (bestTitleEl) {
      bestTitleEl.textContent = isTopBest
        ? copy.bestTitle
        : copy.bestTitleSelected;
    }
    if (bestSubtitle) {
      bestSubtitle.textContent = isTopBest
        ? copy.bestSubTop
        : copy.bestSubManual;
    }
    if (backToBestBtn) {
      backToBestBtn.hidden = isTopBest || !topOpp;
    }

    renderRouteDetailCard(bestContainer!, activeOpp, (netId) => {
      selectedOpportunityId = activeOpp.id;
      selectedNetworkByOppId.set(activeOpp.id, netId);
      recomputeAndRender();
    });
  }

  function renderOpportunitiesTable() {
    oppsContainer!.replaceChildren();
    if (oppsCountEl) {
      oppsCountEl.textContent = `${opportunities.length} ${
        opportunities.length === 1 ? copy.routeSingular : copy.routePlural
      }`;
    }

    if (!snapshot) {
      if (isLoading) {
        const sk = el('div', 'fin-skeleton');
        sk.setAttribute('aria-hidden', 'true');
        oppsContainer!.appendChild(sk);
      }
      return;
    }

    if (opportunities.length === 0) {
      const empty = el('div', 'fin-empty');
      empty.appendChild(
        el(
          'p',
          undefined,
          isEn
            ? 'No combinations match the current filters.'
            : 'No hay combinaciones que cumplan con los filtros actuales.',
        ),
      );
      oppsContainer!.appendChild(empty);
      return;
    }

    const wrapper = el('div', 'table-wrapper');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-labelledby', 'fin-opps-title');

    const table = el('table', 'fin-table');
    table.appendChild(el('caption', undefined, copy.oppsTitle));

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const headers = isEn
      ? [
          'Circuit (ARS → USD → USDT → ARS)',
          'USD acq.',
          'Net USDT',
          'Final ARS',
          'Extra costs',
          'Net profit',
          'Return',
          'Status',
          'Detail',
        ]
      : [
          'Circuito (ARS → USD → USDT → ARS)',
          'USD adq.',
          'USDT netos',
          'ARS finales',
          'Costos extra',
          'Ganancia neta',
          'Rentabilidad',
          'Estado',
          'Detalle',
        ];
    for (let i = 0; i < headers.length; i++) {
      const th = el('th', i >= 1 && i <= 6 ? 'is-num' : undefined, headers[i]);
      th.scope = 'col';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const activeId = selectedOpportunityId ?? opportunities[0]?.id;

    for (const opp of opportunities) {
      const tr = document.createElement('tr');
      if (opp.id === activeId) {
        tr.dataset.selected = 'true';
      }

      const th = document.createElement('th');
      th.scope = 'row';
      const cell = el('div', 'fin-circuit-cell');
      const main = el('div', 'fin-circuit-main');
      main.append(
        createPlatformLink(opp.bank.name, opp.bank.url),
        document.createTextNode(' → '),
        createPlatformLink(opp.buyUsdt.name, opp.buyUsdt.url),
        document.createTextNode(' → '),
        createPlatformLink(opp.sellUsdt.name, opp.sellUsdt.url),
      );
      const subText =
        opp.cryptoTransferType === 'onchain' && opp.availableNetworks.length > 1
          ? `${describeCryptoTransfer(opp, isEn)} · ${opp.availableNetworks.length} ${copy.manualSimNetworksCountSuffix}`
          : describeCryptoTransfer(opp, isEn);
      const sub = el('div', 'fin-circuit-sub', subText);
      cell.append(main, sub);
      th.appendChild(cell);

      const tdUsd = el('td', 'is-num', formatUsd(opp.usdAcquired, 2));
      tdUsd.dataset.label = headers[1];

      const tdUsdt = el('td', 'is-num', formatUsdt(opp.usdtNet, 2));
      tdUsdt.dataset.label = headers[2];

      const tdFinal = el('td', 'is-num', formatArs(opp.finalArs));
      tdFinal.dataset.label = headers[3];

      const tdCosts = document.createElement('td');
      tdCosts.className = 'is-num';
      tdCosts.dataset.label = headers[4];
      tdCosts.appendChild(
        document.createTextNode(formatArs(opp.additionalCostsArs)),
      );
      if (opp.cryptoTransferType === 'onchain') {
        tdCosts.appendChild(
          el(
            'div',
            'fin-table-cost-sub',
            `${formatUsdt(opp.totalTransferFeeUsdt, 2)} · ${formatPct(opp.transferFeePctOfCapital, false)}`,
          ),
        );
      }

      const tdProfit = el(
        'td',
        `is-num ${opp.netProfitArs >= 0 ? 'fin-profit-pos' : 'fin-profit-neg'}`,
        formatSignedArs(opp.netProfitArs),
      );
      tdProfit.dataset.label = headers[5];

      const tdPct = el(
        'td',
        `is-num ${opp.profitPct >= 0 ? 'fin-profit-pos' : 'fin-profit-neg'}`,
        formatPct(opp.profitPct),
      );
      tdPct.dataset.label = headers[6];

      const tdStatus = document.createElement('td');
      tdStatus.dataset.label = headers[7];
      if (opp.isOperable && !opp.isP2pRoute) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Operable' : 'Operable', 'positive'),
        );
      } else if (opp.isOperable && opp.isP2pRoute) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Operable (P2P)' : 'Operable (P2P)', 'accent'),
        );
      } else if (opp.hasClosedMarket) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Bank closed' : 'Banco cerrado', 'warning'),
        );
      } else if (opp.hasStaleData) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Stale' : 'Desactualizada', 'warning'),
        );
      } else {
        tdStatus.appendChild(
          createBadge(isEn ? 'Incompatible' : 'Incompatible', 'negative'),
        );
      }

      const tdAction = document.createElement('td');
      tdAction.dataset.label = headers[8];
      const btn = el(
        'button',
        'fin-inspect-btn',
        isEn ? 'View loop' : 'Ver vuelta',
      );
      btn.type = 'button';
      btn.addEventListener('click', () => {
        selectedOpportunityId = opp.id === opportunities[0]?.id ? null : opp.id;
        renderBestOpportunity();
        renderOpportunitiesTable();
        bestContainer?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      tdAction.appendChild(btn);

      tr.append(
        th,
        tdUsd,
        tdUsdt,
        tdFinal,
        tdCosts,
        tdProfit,
        tdPct,
        tdStatus,
        tdAction,
      );
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    oppsContainer!.appendChild(wrapper);
  }

  function renderOfficialUsdTable(quotes: OfficialUsdQuote[]) {
    tableOficialEl!.replaceChildren();
    if (quotes.length === 0) {
      const empty = el('div', 'fin-empty');
      empty.textContent = isEn
        ? 'No Official USD quotes available.'
        : 'No hay cotizaciones de Dólar Oficial disponibles.';
      tableOficialEl!.appendChild(empty);
      return;
    }

    const wrapper = el('div', 'table-wrapper');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', copy.tabOfficial);

    const table = el('table', 'fin-table');
    table.appendChild(el('caption', undefined, copy.tabOfficial));

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const cols = isEn
      ? [
          'Platform',
          'Buy USD (ask)',
          'Sell USD (bid)',
          'Hours',
          'Status',
          'Updated',
        ]
      : [
          'Plataforma',
          'Compra USD (ask)',
          'Venta USD (bid)',
          'Horario',
          'Estado',
          'Actualización',
        ];
    for (let i = 0; i < cols.length; i++) {
      const th = el('th', i === 1 || i === 2 ? 'is-num' : undefined, cols[i]);
      th.scope = 'col';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const enabledPlanSet = new Set(
      prefs.enabledPlans.map((p) => p.toLowerCase()),
    );
    const tbody = document.createElement('tbody');
    for (const q of quotes) {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      const nameWrap = el('div', 'fin-quote-entity-cell');
      const nameLine = el('div', 'fin-quote-name-line');
      nameLine.appendChild(createPlatformLink(q.name, q.url));

      if (q.quoteTier === 'subscription') {
        const b = createBadge(
          (isEn ? q.tierLabelEn : q.tierLabelEs) ?? copy.tierSubBadge,
          'accent',
        );
        nameLine.appendChild(b);
      } else if (q.quoteTier === 'promotional') {
        nameLine.appendChild(createBadge(copy.tierPromoBadge, 'warning'));
      }
      if (q.hasVerifiedOverride) {
        nameLine.appendChild(
          createBadge(copy.overrideAppliedBadge, 'positive'),
        );
      }
      nameWrap.appendChild(nameLine);

      if (q.verificationSource) {
        const verifText = `${copy.verificationPrefix}${
          q.verifiedAt ? ` ${q.verifiedAt}` : ''
        } · ${q.verificationSource}`;
        nameWrap.appendChild(el('div', 'fin-quote-meta-sub', verifText));
      }
      th.appendChild(nameWrap);

      const tdAsk = el('td', 'is-num', formatArs(q.ask));
      tdAsk.dataset.label = cols[1];

      const tdBid = el('td', 'is-num', q.bid !== null ? formatArs(q.bid) : '—');
      tdBid.dataset.label = cols[2];

      const tdHours = el('td', undefined, q.hoursLabel);
      tdHours.dataset.label = cols[3];

      const tdStatus = document.createElement('td');
      tdStatus.dataset.label = cols[4];
      const statusStack = el('div', 'fin-status-stack');
      const statusInfo = getStatusBadgeInfo(q.marketStatus);
      statusStack.appendChild(createBadge(statusInfo.label, statusInfo.tone));

      if (q.availabilityConfidence) {
        const confInfo = getConfidenceBadgeInfo(q.availabilityConfidence);
        statusStack.appendChild(createBadge(confInfo.label, confInfo.tone));
      }

      const planMissing =
        q.quoteTier === 'subscription' &&
        Boolean(q.requiredPlanId) &&
        !enabledPlanSet.has((q.requiredPlanId ?? '').toLowerCase());
      if (planMissing) {
        statusStack.appendChild(
          createBadge(copy.tierPlanRequiredBadge, 'warning'),
        );
      }

      if (q.isStale) {
        statusStack.appendChild(
          createBadge(isEn ? 'Stale' : 'Desactualizado', 'warning'),
        );
      }
      tdStatus.appendChild(statusStack);

      const reason = isEn ? q.statusReasonEn : q.statusReasonEs;
      if (reason) {
        tdStatus.appendChild(el('div', 'fin-quote-meta-sub', reason));
      }

      const tdAge = el('td', undefined, formatRelativeAge(q.ageSeconds));
      tdAge.dataset.label = cols[5];

      tr.append(th, tdAsk, tdBid, tdHours, tdStatus, tdAge);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    tableOficialEl!.appendChild(wrapper);
  }

  function renderCryptoTable(
    container: HTMLElement,
    quotes: CryptoQuote[],
    market: 'usd' | 'ars',
  ) {
    container.replaceChildren();
    const label = market === 'usd' ? 'USDT / USD' : 'USDT / ARS';
    if (quotes.length === 0) {
      const empty = el('div', 'fin-empty');
      empty.textContent = isEn
        ? `No ${label} quotes available.`
        : `No hay cotizaciones de ${label} disponibles.`;
      container.appendChild(empty);
      return;
    }

    const wrapper = el('div', 'table-wrapper');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', label);

    const table = el('table', 'fin-table');
    table.appendChild(el('caption', undefined, label));

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const cols =
      market === 'usd'
        ? isEn
          ? [
              'Exchange',
              'totalAsk (buy)',
              'base ask',
              'totalBid (sell)',
              'USD funding',
              'Status',
              'Age',
            ]
          : [
              'Exchange',
              'totalAsk (compra)',
              'ask base',
              'totalBid (venta)',
              'Fondeo USD',
              'Estado',
              'Antigüedad',
            ]
        : isEn
          ? [
              'Exchange',
              'totalBid (sell)',
              'base bid',
              'totalAsk (buy)',
              'ARS withdraw',
              'Status',
              'Age',
            ]
          : [
              'Exchange',
              'totalBid (venta)',
              'bid base',
              'totalAsk (compra)',
              'Retiro ARS',
              'Estado',
              'Antigüedad',
            ];

    for (let i = 0; i < cols.length; i++) {
      const th = el('th', i >= 1 && i <= 3 ? 'is-num' : undefined, cols[i]);
      th.scope = 'col';
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const q of quotes) {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.scope = 'row';
      th.appendChild(createPlatformLink(q.name, q.url));

      const formatVal = (n: number) =>
        n > 0
          ? market === 'usd'
            ? `US$ ${n.toFixed(4)}`
            : formatArs(n)
          : isEn
            ? 'No liquidity'
            : 'Sin liquidez';

      const primary = market === 'usd' ? q.totalAsk : q.totalBid;
      const base = market === 'usd' ? q.ask : q.bid;
      const counter = market === 'usd' ? q.totalBid : q.totalAsk;

      const tdPrimary = el('td', 'is-num', formatVal(primary));
      tdPrimary.dataset.label = cols[1];

      const tdBase = el('td', 'is-num', formatVal(base));
      tdBase.dataset.label = cols[2];

      const tdCounter = el('td', 'is-num', formatVal(counter));
      tdCounter.dataset.label = cols[3];

      const methodText =
        market === 'usd'
          ? q.usdDepositMethod === 'cbu_ar'
            ? isEn
              ? 'Local CBU'
              : 'CBU / Local'
            : q.usdDepositMethod === 'p2p'
              ? 'P2P'
              : isEn
                ? 'International'
                : 'Internacional'
          : q.arsWithdrawMethod === 'cvu_cbu'
            ? 'CVU / CBU'
            : q.arsWithdrawMethod === 'p2p'
              ? 'P2P'
              : isEn
                ? 'International'
                : 'Internacional';
      const tdMethod = el('td', undefined, methodText);
      tdMethod.dataset.label = cols[4];

      const tdStatus = document.createElement('td');
      tdStatus.dataset.label = cols[5];
      if (!q.hasLiquidity) {
        tdStatus.appendChild(
          createBadge(isEn ? 'No liquidity' : 'Sin liquidez', 'negative'),
        );
      } else if (q.isStale) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Stale' : 'Desactualizada', 'warning'),
        );
      } else if (q.isAging) {
        tdStatus.appendChild(
          createBadge(isEn ? 'Aging' : 'Envejeciendo', 'warning'),
        );
      } else {
        tdStatus.appendChild(
          createBadge(isEn ? 'Fresh' : 'Vigente', 'positive'),
        );
      }

      const tdAge = el('td', undefined, formatRelativeAge(q.ageSeconds));
      tdAge.dataset.label = cols[6];

      tr.append(th, tdPrimary, tdBase, tdCounter, tdMethod, tdStatus, tdAge);
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrapper.appendChild(table);
    container.appendChild(wrapper);
  }

  function renderMarketTables() {
    if (!snapshot) return;
    const effectiveBanks = getEffectiveOfficialUsd(snapshot);
    renderOfficialUsdTable(
      sortOfficialUsdQuotes(
        effectiveBanks,
        sortMarketsByBestPrice,
        prefs.enabledPlans,
      ),
    );
    renderCryptoTable(
      tableUsdtUsdEl!,
      sortCryptoQuotes(snapshot.usdtUsd, 'usd', sortMarketsByBestPrice),
      'usd',
    );
    renderCryptoTable(
      tableUsdtArsEl!,
      sortCryptoQuotes(snapshot.usdtArs, 'ars', sortMarketsByBestPrice),
      'ars',
    );
  }

  function syncManualSelectors(current: MarketSnapshot) {
    if (!manualBankEl || !manualBuyEl || !manualSellEl) return;

    const effectiveBanks = sortOfficialUsdQuotes(
      getEffectiveOfficialUsd(current),
      false,
      prefs.enabledPlans,
    ).filter((b) => Number.isFinite(b.ask) && b.ask > 0);
    const validBuyers = sortCryptoQuotes(current.usdtUsd, 'usd', false).filter(
      (q) => q.hasLiquidity && Number.isFinite(q.totalAsk) && q.totalAsk > 0,
    );
    const validSellers = sortCryptoQuotes(current.usdtArs, 'ars', false).filter(
      (q) => q.hasLiquidity && Number.isFinite(q.totalBid) && q.totalBid > 0,
    );

    const bestDefault = opportunities[0];
    if (
      !manualBankSlug ||
      !effectiveBanks.some((b) => b.slug === manualBankSlug)
    ) {
      manualBankSlug =
        bestDefault?.bank.slug ?? effectiveBanks[0]?.slug ?? null;
    }
    if (!manualBuySlug || !validBuyers.some((q) => q.slug === manualBuySlug)) {
      manualBuySlug = bestDefault?.buyUsdt.slug ?? validBuyers[0]?.slug ?? null;
    }
    if (
      !manualSellSlug ||
      !validSellers.some((q) => q.slug === manualSellSlug)
    ) {
      manualSellSlug =
        bestDefault?.sellUsdt.slug ?? validSellers[0]?.slug ?? null;
    }

    manualBankEl.replaceChildren();
    for (const bank of effectiveBanks) {
      const opt = document.createElement('option');
      opt.value = bank.slug;
      const statusSuffix =
        bank.marketStatus === 'open'
          ? ''
          : ` · ${getStatusBadgeInfo(bank.marketStatus).label}`;
      opt.textContent = `${bank.name} (${formatArs(bank.ask)}${statusSuffix})`;
      manualBankEl.appendChild(opt);
    }
    if (manualBankSlug) manualBankEl.value = manualBankSlug;

    manualBuyEl.replaceChildren();
    for (const q of validBuyers) {
      const opt = document.createElement('option');
      opt.value = q.slug;
      opt.textContent = `${q.name} (US$ ${q.totalAsk.toFixed(4)})`;
      manualBuyEl.appendChild(opt);
    }
    if (manualBuySlug) manualBuyEl.value = manualBuySlug;

    manualSellEl.replaceChildren();
    for (const q of validSellers) {
      const opt = document.createElement('option');
      opt.value = q.slug;
      opt.textContent = `${q.name} (${formatArs(q.totalBid)})`;
      manualSellEl.appendChild(opt);
    }
    if (manualSellSlug) manualSellEl.value = manualSellSlug;
  }

  function renderManualSimulator() {
    if (!manualResultEl) return;
    if (!snapshot) {
      manualResultEl.replaceChildren(
        el('div', 'fin-empty', copy.manualSimEmpty),
      );
      return;
    }

    const effectiveBanks = getEffectiveOfficialUsd(snapshot);
    const bank =
      effectiveBanks.find((b) => b.slug === manualBankSlug) ??
      effectiveBanks[0] ??
      null;
    const buy =
      snapshot.usdtUsd.find(
        (q) => q.slug === manualBuySlug && q.hasLiquidity,
      ) ??
      snapshot.usdtUsd.find((q) => q.hasLiquidity) ??
      null;
    const sell =
      snapshot.usdtArs.find(
        (q) => q.slug === manualSellSlug && q.hasLiquidity,
      ) ??
      snapshot.usdtArs.find((q) => q.hasLiquidity) ??
      null;

    if (!bank || !buy || !sell) {
      manualResultEl.replaceChildren(
        el('div', 'fin-empty', copy.manualSimEmpty),
      );
      return;
    }

    const simOpp = evaluateSingleArbitrageRoute({
      bank,
      buyUsdt: buy,
      sellUsdt: sell,
      usdtFees: snapshot.usdtFees,
      capitalArs: manualCapitalArs,
      enabledPlans: prefs.enabledPlans,
      preferredNetwork: manualNetworkId ?? undefined,
    });

    if (manualNetworkEl) {
      manualNetworkEl.replaceChildren();
      if (simOpp.cryptoTransferType === 'same_platform') {
        manualNetworkEl.disabled = true;
        const opt = document.createElement('option');
        opt.value = '__same__';
        opt.textContent = copy.manualSimSamePlatform;
        manualNetworkEl.appendChild(opt);
      } else if (simOpp.cryptoTransferType === 'internal') {
        manualNetworkEl.disabled = true;
        const opt = document.createElement('option');
        opt.value = '__internal__';
        opt.textContent = copy.manualSimInternal;
        manualNetworkEl.appendChild(opt);
      } else if (simOpp.availableNetworks.length === 0) {
        manualNetworkEl.disabled = true;
        const opt = document.createElement('option');
        opt.value = '__none__';
        opt.textContent = copy.manualSimNoCommonNetwork;
        manualNetworkEl.appendChild(opt);
      } else {
        manualNetworkEl.disabled = false;
        for (const netOpt of simOpp.availableNetworks) {
          const opt = document.createElement('option');
          opt.value = netOpt.network;
          const tag = netOpt.isBonified
            ? ` · ${copy.networksBonifiedBadge}`
            : !netOpt.verified
              ? ` · ${copy.networksUnverifiedBadge}`
              : '';
          const memo = netOpt.requiresMemo ? ' [MEMO]' : '';
          const costStr =
            netOpt.withdrawFeeUsdt === null
              ? copy.networksUnverifiedBadge
              : formatUsdt(netOpt.totalFeeUsdt, 2);
          opt.textContent = `${netOpt.label} (${costStr}${tag})${memo}`;
          manualNetworkEl.appendChild(opt);
        }
        if (simOpp.transferNetwork) {
          manualNetworkEl.value = simOpp.transferNetwork;
        }
      }
    }

    renderRouteDetailCard(manualResultEl, simOpp, (netId) => {
      manualNetworkId = netId;
      renderManualSimulator();
    });
  }

  function recomputeAndRender() {
    if (!snapshot) {
      allComputedOpportunities = [];
      renderBestOpportunity();
      renderOpportunitiesTable();
      renderManualSimulator();
      return;
    }

    const effectiveBanks = getEffectiveOfficialUsd(snapshot);
    const computed = computeArbitrageOpportunities({
      officialUsd: effectiveBanks,
      usdtUsd: snapshot.usdtUsd,
      usdtArs: snapshot.usdtArs,
      usdtFees: snapshot.usdtFees,
      options: {
        capitalArs: prefs.capitalArs,
        selectedBanks:
          prefs.selectedBanks === null ? undefined : prefs.selectedBanks,
        selectedExchanges:
          prefs.selectedExchanges === null
            ? undefined
            : prefs.selectedExchanges,
        enabledPlans: prefs.enabledPlans,
        onlyOperableNow: prefs.onlyOperableNow,
        includeP2p: prefs.includeP2p,
        includeIncompatible: prefs.includeIncompatible,
        maxResults: 60,
      },
    }).map((opp) => {
      const manualNet = selectedNetworkByOppId.get(opp.id);
      return manualNet
        ? applyNetworkOverrideToOpportunity(opp, manualNet)
        : opp;
    });

    computed.sort((a, b) => {
      if (a.isOperable !== b.isOperable) return a.isOperable ? -1 : 1;
      if (Math.abs(b.profitPct - a.profitPct) > 1e-9) {
        return b.profitPct - a.profitPct;
      }
      return a.additionalCostsArs - b.additionalCostsArs;
    });

    allComputedOpportunities = computed;
    opportunities = prefs.onlyProfitable
      ? computed.filter((o) => o.netProfitArs > 0)
      : computed;

    if (
      selectedOpportunityId &&
      !allComputedOpportunities.some((o) => o.id === selectedOpportunityId)
    ) {
      selectedOpportunityId = null;
    }

    renderBestOpportunity();
    renderOpportunitiesTable();
    syncManualSelectors(snapshot);
    renderManualSimulator();
  }

  async function fetchSnapshot(forceRefresh = false) {
    if (activeFetchController) {
      activeFetchController.abort();
    }
    const controller = new AbortController();
    activeFetchController = controller;

    isLoading = true;
    refreshBtn!.disabled = true;
    setStatus(
      'loading',
      forceRefresh ? copy.statusUpdating : copy.statusConsulting,
    );

    try {
      const params = new URLSearchParams({
        capital: String(Math.round(prefs.capitalArs)),
      });
      if (forceRefresh) {
        params.set('refresh', '1');
      }

      const response = await fetch(
        `/api/finanzas/snapshot?${params.toString()}`,
        {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        },
      );

      if (response.status === 401) {
        window.location.assign(isEn ? '/en/?finanzas=auth' : '/?finanzas=auth');
        return;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as MarketSnapshot;
      snapshot = data;
      lastFetchCompletedAt = Date.now();
      nextRefreshAtMs = lastFetchCompletedAt + AUTO_REFRESH_SECONDS * 1000;
      countdownEl!.textContent = `${copy.nextRefreshPrefix} ${AUTO_REFRESH_SECONDS} s`;
      updatedAtEl!.textContent = `${copy.updatedPrefix} ${formatBuenosAiresDateTime(data.fetchedAt)}`;
      if (volumeInfoEl) {
        volumeInfoEl.textContent = `${copy.queriedVolumePrefix} ${formatUsdt(data.volumeUsdt, 0)} (ref. ${formatArs(data.referenceUsdAsk)})`;
      }

      const hasFailures = Object.values(data.sources).some((s) => !s.ok);
      const hasFallback = Object.values(data.sources).some(
        (s) => s.status === 'stale-fallback',
      );
      if (hasFailures || hasFallback) {
        setStatus('warning', copy.statusPartial);
      } else {
        setStatus(
          'live',
          data.cached ? copy.statusLiveCached : copy.statusLive,
        );
      }

      renderAlerts(data);
      buildPlatformSelectors(data);
      renderMarketTables();
      recomputeAndRender();
      entitiesController.setMarketSnapshot(data, prefs.capitalArs);
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return;
      if (activeFetchController === controller) {
        isLoading = false;
      }
      const message = error instanceof Error ? error.message : 'Network error';
      setStatus('error', copy.statusError);
      renderAlerts(
        snapshot,
        isEn
          ? `Could not refresh market quotes (${message}).`
          : `No se pudieron actualizar las cotizaciones (${message}).`,
      );
      if (!snapshot) {
        renderBestOpportunity();
        renderOpportunitiesTable();
      }
    } finally {
      if (activeFetchController === controller) {
        isLoading = false;
        refreshBtn!.disabled = false;
      }
    }
  }

  function applyCapitalChange(newCapital: number, triggerServerCheck: boolean) {
    const clamped = Math.min(500_000_000, Math.max(1000, newCapital));
    prefs.capitalArs = clamped;
    if (!manualCustomCapital) {
      manualCapitalArs = clamped;
      if (manualCapitalEl) {
        manualCapitalEl.value = new Intl.NumberFormat('es-AR', {
          maximumFractionDigits: 2,
        }).format(clamped);
      }
    }
    savePreferences(prefs);
    syncPresetButtons();
    recomputeAndRender();
    if (snapshot) {
      entitiesController.setMarketSnapshot(snapshot, clamped);
    }

    if (triggerServerCheck) {
      if (capitalDebounceTimer !== null) {
        window.clearTimeout(capitalDebounceTimer);
      }
      capitalDebounceTimer = window.setTimeout(() => {
        void fetchSnapshot(false);
      }, 600);
    }
  }

  capitalInput.addEventListener('input', () => {
    const parsed = parseArgentineNumber(capitalInput.value);
    if (parsed !== null) {
      applyCapitalChange(parsed, true);
    }
  });

  capitalInput.addEventListener('blur', () => {
    const parsed = parseArgentineNumber(capitalInput.value);
    const finalValue = parsed ?? prefs.capitalArs;
    capitalInput.value = new Intl.NumberFormat('es-AR', {
      maximumFractionDigits: 2,
    }).format(finalValue);
  });

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const value = Number(btn.dataset.capitalPreset);
      if (!Number.isFinite(value) || value < 1000) return;
      capitalInput.value = new Intl.NumberFormat('es-AR', {
        maximumFractionDigits: 2,
      }).format(value);
      applyCapitalChange(value, true);
    });
  }

  const syncFilterCheckbox = (
    input: HTMLInputElement,
    key:
      | 'onlyOperableNow'
      | 'includeP2p'
      | 'onlyProfitable'
      | 'includeIncompatible',
  ) => {
    input.addEventListener('change', () => {
      prefs[key] = input.checked;
      savePreferences(prefs);
      recomputeAndRender();
    });
  };
  syncFilterCheckbox(filterOperable, 'onlyOperableNow');
  syncFilterCheckbox(filterP2p, 'includeP2p');
  syncFilterCheckbox(filterProfitable, 'onlyProfitable');
  syncFilterCheckbox(filterIncompatible, 'includeIncompatible');

  selectAllBtn?.addEventListener('click', () => {
    prefs.selectedBanks = null;
    prefs.selectedExchanges = null;
    savePreferences(prefs);
    if (snapshot) buildPlatformSelectors(snapshot);
    entitiesController.syncSelectedPlatforms(null, null);
    recomputeAndRender();
  });

  selectArBtn?.addEventListener('click', () => {
    if (!snapshot) return;
    prefs.selectedBanks = null;
    const localExchanges = Array.from(
      new Set(
        [...snapshot.usdtUsd, ...snapshot.usdtArs]
          .filter(
            (q) =>
              q.usdDepositMethod === 'cbu_ar' ||
              q.arsWithdrawMethod === 'cvu_cbu',
          )
          .map((q) => q.slug),
      ),
    );
    prefs.selectedExchanges = localExchanges;
    savePreferences(prefs);
    buildPlatformSelectors(snapshot);
    entitiesController.syncSelectedPlatforms(null, localExchanges);
    recomputeAndRender();
  });

  selectNoneBtn?.addEventListener('click', () => {
    prefs.selectedBanks = [];
    prefs.selectedExchanges = [];
    savePreferences(prefs);
    if (snapshot) buildPlatformSelectors(snapshot);
    entitiesController.syncSelectedPlatforms([], []);
    recomputeAndRender();
  });

  bestPriceBtn?.addEventListener('click', () => {
    sortMarketsByBestPrice = !sortMarketsByBestPrice;
    bestPriceBtn.setAttribute(
      'aria-pressed',
      sortMarketsByBestPrice ? 'true' : 'false',
    );
    renderMarketTables();
  });

  overrideApplyBtn?.addEventListener('click', () => {
    const slug = overrideEntityEl?.value;
    if (!slug) return;
    const rawAsk = overrideAskEl?.value?.trim() ?? '';
    const parsedAsk = rawAsk ? parseArgentineNumber(rawAsk) : null;
    const forcedStatus = (overrideStatusEl?.value ??
      'auto') as OfficialUsdUserOverride['forcedStatus'];
    const note = overrideNoteEl?.value?.trim() || undefined;
    const treatAsNormal = Boolean(overrideNormalTierEl?.checked);

    prefs.quoteOverrides[slug] = {
      slug,
      ask: parsedAsk,
      forcedStatus,
      treatAsNormal,
      note,
      updatedAt: new Date().toISOString(),
    };
    savePreferences(prefs);
    if (overrideAskEl) overrideAskEl.value = '';
    if (overrideNoteEl) overrideNoteEl.value = '';
    if (snapshot) {
      renderAlerts(snapshot);
      renderActiveOverrides(snapshot);
      renderMarketTables();
      recomputeAndRender();
    }
  });

  manualBankEl?.addEventListener('change', () => {
    manualBankSlug = manualBankEl.value || null;
    renderManualSimulator();
  });

  manualBuyEl?.addEventListener('change', () => {
    manualBuySlug = manualBuyEl.value || null;
    manualNetworkId = null;
    renderManualSimulator();
  });

  manualSellEl?.addEventListener('change', () => {
    manualSellSlug = manualSellEl.value || null;
    manualNetworkId = null;
    renderManualSimulator();
  });

  manualNetworkEl?.addEventListener('change', () => {
    manualNetworkId = manualNetworkEl.value || null;
    renderManualSimulator();
  });

  manualCapitalEl?.addEventListener('input', () => {
    const parsed = parseArgentineNumber(manualCapitalEl.value);
    if (parsed !== null) {
      manualCustomCapital = true;
      manualCapitalArs = Math.min(500_000_000, Math.max(1000, parsed));
      renderManualSimulator();
    }
  });

  manualCapitalEl?.addEventListener('blur', () => {
    const parsed = parseArgentineNumber(manualCapitalEl.value);
    const finalValue = parsed
      ? Math.min(500_000_000, Math.max(1000, parsed))
      : manualCapitalArs;
    manualCapitalArs = finalValue;
    manualCapitalEl.value = new Intl.NumberFormat('es-AR', {
      maximumFractionDigits: 2,
    }).format(finalValue);
  });

  backToBestBtn?.addEventListener('click', () => {
    selectedOpportunityId = null;
    renderBestOpportunity();
    renderOpportunitiesTable();
  });

  manualLoadBestBtn?.addEventListener('click', () => {
    const best = opportunities[0];
    if (!snapshot) return;
    manualCustomCapital = false;
    manualCapitalArs = prefs.capitalArs;
    if (manualCapitalEl) {
      manualCapitalEl.value = new Intl.NumberFormat('es-AR', {
        maximumFractionDigits: 2,
      }).format(manualCapitalArs);
    }
    if (best) {
      manualBankSlug = best.bank.slug;
      manualBuySlug = best.buyUsdt.slug;
      manualSellSlug = best.sellUsdt.slug;
      manualNetworkId = best.transferNetwork;
    } else {
      manualBankSlug = null;
      manualBuySlug = null;
      manualSellSlug = null;
      manualNetworkId = null;
    }
    syncManualSelectors(snapshot);
    renderManualSimulator();
  });

  for (const tab of marketTabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.marketTab;
      for (const item of marketTabs) {
        item.setAttribute(
          'aria-selected',
          item.dataset.marketTab === target ? 'true' : 'false',
        );
      }
      for (const panel of marketPanels) {
        if (target === 'all' || panel.dataset.marketPanel === target) {
          panel.removeAttribute('hidden');
        } else {
          panel.setAttribute('hidden', '');
        }
      }
    });
  }

  refreshBtn.addEventListener('click', () => {
    if (activeSection === 'entidades') {
      void entitiesController.refresh();
    } else if (activeSection === 'historico') {
      void historyController.refresh();
    } else {
      void fetchSnapshot(true);
    }
  });

  logoutBtn.addEventListener('click', async () => {
    logoutBtn.disabled = true;
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } finally {
      window.location.assign(isEn ? '/en/' : '/');
    }
  });

  const intervalId = window.setInterval(() => {
    if (document.hidden || isLoading) return;
    const remaining = Math.max(
      0,
      Math.ceil((nextRefreshAtMs - Date.now()) / 1000),
    );
    countdownEl.textContent = `${copy.nextRefreshPrefix} ${remaining} s`;
    if (remaining === 0) {
      nextRefreshAtMs = Date.now() + AUTO_REFRESH_SECONDS * 1000;
      void fetchSnapshot(false);
    }
  }, 1000);

  document.addEventListener('visibilitychange', () => {
    if (
      !document.hidden &&
      !isLoading &&
      lastFetchCompletedAt > 0 &&
      Date.now() - lastFetchCompletedAt >= AUTO_REFRESH_SECONDS * 1000
    ) {
      void fetchSnapshot(false);
    }
  });

  window.addEventListener('pagehide', () => {
    window.clearInterval(intervalId);
  });

  void fetchSnapshot(false);
}
