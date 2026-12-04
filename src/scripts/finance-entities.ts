import type { Locale } from '../i18n/ui';
import { filterEntities } from '../lib/finanzas/entities-catalog';
import { formatArs, formatBuenosAiresDateTime } from '../lib/finanzas/format';
import { getFinanzasCopy } from '../lib/finanzas/i18n';
import { sanitizeExternalUrl } from '../lib/finanzas/platforms';
import type {
  EntitiesCatalogSnapshot,
  EntityKind,
  EntityOperationType,
  EntityRecord,
  LimitField,
  LimitStatus,
} from '../lib/finanzas/types';

export interface EntitiesController {
  ensureLoaded: () => Promise<void>;
  refresh: () => Promise<void>;
  syncSelectedPlatforms: (
    selectedBanks: string[] | null,
    selectedExchanges: string[] | null,
  ) => void;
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

function kindLabel(kind: EntityKind, locale: Locale): string {
  const copy = getFinanzasCopy(locale);
  switch (kind) {
    case 'bank':
      return copy.entitiesTypeBank;
    case 'wallet':
      return copy.entitiesTypeWallet;
    case 'broker':
      return copy.entitiesTypeBroker;
    case 'exchange':
      return copy.entitiesTypeExchange;
  }
}

function limitBadgeInfo(
  status: LimitStatus,
  locale: Locale,
): { label: string; tone: 'positive' | 'accent' | 'warning' | 'neutral' } {
  const copy = getFinanzasCopy(locale);
  switch (status) {
    case 'api_live':
      return { label: copy.limitBadgeApi, tone: 'positive' };
    case 'documented':
      return { label: copy.limitBadgeDocs, tone: 'accent' };
    case 'personalized':
      return { label: copy.limitBadgePersonalized, tone: 'warning' };
    case 'not_published':
      return { label: copy.limitBadgeUnavailable, tone: 'neutral' };
  }
}

export function createEntitiesController(options: {
  locale: Locale;
  getSelectedPlatforms: () => {
    selectedBanks: string[] | null;
    selectedExchanges: string[] | null;
  };
}): EntitiesController {
  const { locale, getSelectedPlatforms } = options;
  const t = getFinanzasCopy(locale);

  const searchInput = document.getElementById(
    'fin-ent-search',
  ) as HTMLInputElement | null;
  const typeSelect = document.getElementById(
    'fin-ent-type',
  ) as HTMLSelectElement | null;
  const currencySelect = document.getElementById(
    'fin-ent-currency',
  ) as HTMLSelectElement | null;
  const opSelect = document.getElementById(
    'fin-ent-op',
  ) as HTMLSelectElement | null;
  const onlyMineCheckbox = document.getElementById(
    'fin-ent-only-mine',
  ) as HTMLInputElement | null;
  const refreshBtn = document.getElementById(
    'fin-entities-refresh',
  ) as HTMLButtonElement | null;
  const syncBadge = document.getElementById('fin-entities-sync');
  const countEl = document.getElementById('fin-entities-count');
  const alertsEl = document.getElementById('fin-entities-alerts');
  const gridEl = document.getElementById('fin-entities-grid');
  const uvaBadge = document.getElementById('fin-uva-badge');
  const regListEl = document.getElementById('fin-regulations-list');

  let catalog: EntitiesCatalogSnapshot | null = null;
  let isLoading = false;

  const renderCatalog = () => {
    if (!gridEl || !regListEl || !catalog) return;

    const platforms = getSelectedPlatforms();
    const visible = filterEntities(catalog.entities, {
      query: searchInput?.value ?? '',
      kind: (typeSelect?.value as EntityKind | 'all') ?? 'all',
      currency: currencySelect?.value ?? 'all',
      operation: (opSelect?.value as EntityOperationType | 'all') ?? 'all',
      onlySelectedPlatforms: onlyMineCheckbox?.checked ?? false,
      selectedBanks: platforms.selectedBanks,
      selectedExchanges: platforms.selectedExchanges,
    });

    if (countEl) {
      countEl.textContent = `${visible.length} / ${catalog.entities.length} ${t.entitiesCountSuffix}`;
    }

    if (syncBadge) {
      syncBadge.textContent = `${t.entitiesSyncLabel} · ${formatBuenosAiresDateTime(catalog.fetchedAt)}`;
    }

    if (uvaBadge) {
      uvaBadge.textContent = catalog.uvaValue
        ? `${t.normativeUvaLabel} ${formatArs(catalog.uvaValue)} (${catalog.uvaDate ?? ''})`
        : `${t.normativeUvaLabel} —`;
    }

    gridEl.replaceChildren();
    if (visible.length === 0) {
      const empty = el('div', 'fin-empty');
      empty.textContent = t.entitiesEmpty;
      gridEl.appendChild(empty);
    } else {
      for (const entity of visible) {
        gridEl.appendChild(renderEntityCard(entity));
      }
    }

    regListEl.replaceChildren();
    for (const rule of catalog.regulations) {
      const card = el('article', 'fin-reg-card');
      const head = el('div', 'fin-reg-head');
      const auth = el('span', 'fin-badge', rule.authority);
      auth.dataset.tone = 'accent';

      const catBadge = el(
        'span',
        'fin-badge',
        rule.category === 'operational_limit'
          ? t.normativeOperationalBadge
          : t.normativeThresholdBadge,
      );
      catBadge.dataset.tone =
        rule.category === 'operational_limit' ? 'positive' : 'warning';

      head.append(auth, catBadge);

      const title = el(
        'h3',
        'fin-reg-title',
        locale === 'en' ? rule.titleEn : rule.titleEs,
      );
      const amount = el(
        'p',
        'fin-reg-amount fin-num',
        locale === 'en' ? rule.amountTextEn : rule.amountTextEs,
      );
      const summary = el(
        'p',
        'fin-reg-summary',
        locale === 'en' ? rule.summaryEn : rule.summaryEs,
      );
      const note = el(
        'p',
        'fin-hint',
        locale === 'en' ? rule.noteEn : rule.noteEs,
      );

      const safeSource = sanitizeExternalUrl(rule.sourceUrl);
      card.append(head, title, amount, summary, note);
      if (safeSource) {
        const link = el(
          'a',
          'fin-ext-link fin-reg-link',
          t.entitiesFieldSource,
        );
        link.href = safeSource;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        card.appendChild(link);
      }
      regListEl.appendChild(card);
    }
  };

  const renderEntityCard = (entity: EntityRecord): HTMLElement => {
    const card = el('article', 'fin-entity-card');

    const top = el('div', 'fin-entity-top');
    const identity = el('div', 'fin-entity-identity');

    if (entity.logoUrl) {
      const img = document.createElement('img');
      img.className = 'fin-entity-logo';
      img.src = entity.logoUrl;
      img.alt = '';
      img.width = 36;
      img.height = 36;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      identity.appendChild(img);
    } else {
      const mono = el(
        'span',
        'fin-entity-monogram',
        entity.name.slice(0, 2).toUpperCase(),
      );
      mono.setAttribute('aria-hidden', 'true');
      identity.appendChild(mono);
    }

    const titleWrap = el('div', 'fin-entity-title-wrap');
    const title = el('h3', 'fin-entity-name');
    const safeUrl = sanitizeExternalUrl(entity.officialUrl);
    if (safeUrl) {
      const a = el('a', 'fin-ext-link', entity.name);
      a.href = safeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      title.appendChild(a);
    } else {
      title.textContent = entity.name;
    }

    const badges = el('div', 'fin-entity-badges');
    const kindBadge = el('span', 'fin-badge', kindLabel(entity.kind, locale));
    kindBadge.dataset.tone = 'accent';
    badges.appendChild(kindBadge);

    if (entity.apiEnriched) {
      const apiBadge = el('span', 'fin-badge', t.limitBadgeApi);
      apiBadge.dataset.tone = 'positive';
      badges.appendChild(apiBadge);
    }
    const hoursBadge = el(
      'span',
      'fin-badge',
      entity.is24x7 ? '24/7' : entity.hoursLabel,
    );
    hoursBadge.dataset.tone = entity.is24x7 ? 'positive' : 'neutral';
    badges.appendChild(hoursBadge);

    titleWrap.append(title, badges);
    identity.appendChild(titleWrap);
    top.appendChild(identity);

    const currenciesRow = el('div', 'fin-entity-currencies');
    for (const c of entity.supportedCurrencies) {
      currenciesRow.appendChild(el('span', 'fin-currency-tag', c));
    }

    const metaList = el('dl', 'fin-entity-meta');
    const addMeta = (label: string, valNode: string | HTMLElement) => {
      const row = el('div', 'fin-entity-meta-row');
      const dt = el('dt', undefined, label);
      const dd = el('dd');
      if (typeof valNode === 'string') dd.textContent = valNode;
      else dd.appendChild(valNode);
      row.append(dt, dd);
      metaList.appendChild(row);
    };

    addMeta(
      t.entitiesFieldCommissions,
      locale === 'en' ? entity.commissionsEn : entity.commissionsEs,
    );
    if (entity.networkWithdrawFees) {
      const feeSummary = Object.entries(entity.networkWithdrawFees)
        .slice(0, 5)
        .map(([net, fee]) => `${net}: ${fee} USDT`)
        .join(' · ');
      addMeta('USDT /api/fees', feeSummary);
    }
    addMeta(
      t.entitiesFieldConditions,
      locale === 'en' ? entity.conditionsEn : entity.conditionsEs,
    );
    addMeta(
      t.entitiesFieldVerification,
      locale === 'en' ? entity.verificationEn : entity.verificationEs,
    );

    const safeSrc = sanitizeExternalUrl(entity.sourceUrl);
    if (safeSrc) {
      const srcLink = el('a', 'fin-ext-link', entity.sourceName);
      srcLink.href = safeSrc;
      srcLink.target = '_blank';
      srcLink.rel = 'noopener noreferrer';
      addMeta(t.entitiesFieldSource, srcLink);
    } else {
      addMeta(t.entitiesFieldSource, entity.sourceName);
    }
    addMeta(
      t.entitiesFieldUpdated,
      formatBuenosAiresDateTime(entity.updatedAt),
    );

    const limitsDetails = el('details', 'fin-entity-limits');
    const summary = el('summary', undefined, t.entitiesLimitsSummary);
    limitsDetails.appendChild(summary);

    const limitsGrid = el('dl', 'fin-limits-grid');
    const limitRows: Array<[string, LimitField]> = [
      [t.limitPerOp, entity.limits.perOperation],
      [t.limitDaily, entity.limits.daily],
      [t.limitWeekly, entity.limits.weekly],
      [t.limitMonthly, entity.limits.monthly],
      [t.limitAnnual, entity.limits.annual],
      [t.limitDeposits, entity.limits.deposits],
      [t.limitWithdrawals, entity.limits.withdrawals],
      [t.limitTransfers, entity.limits.transfers],
      [t.limitConversions, entity.limits.conversions],
    ];

    for (const [label, field] of limitRows) {
      const item = el('div', 'fin-limit-row');
      const dt = el('dt', 'fin-limit-dt');
      dt.appendChild(el('span', undefined, label));
      const badgeInfo = limitBadgeInfo(field.status, locale);
      const stBadge = el('span', 'fin-badge', badgeInfo.label);
      if (badgeInfo.tone !== 'neutral') stBadge.dataset.tone = badgeInfo.tone;
      dt.appendChild(stBadge);

      const dd = el(
        'dd',
        'fin-limit-dd',
        locale === 'en' ? field.valueEn : field.valueEs,
      );
      item.append(dt, dd);
      limitsGrid.appendChild(item);
    }

    limitsDetails.appendChild(limitsGrid);
    card.append(top, currenciesRow, metaList, limitsDetails);
    return card;
  };

  const fetchCatalog = async (forceRefresh = false) => {
    if (isLoading) return;
    isLoading = true;
    if (refreshBtn) refreshBtn.disabled = true;
    alertsEl?.replaceChildren();

    try {
      const url = forceRefresh
        ? '/api/finanzas/entities?refresh=1'
        : '/api/finanzas/entities';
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
      catalog = (await response.json()) as EntitiesCatalogSnapshot;
      renderCatalog();
    } catch (error) {
      if (alertsEl) {
        const box = el('div', 'fin-alert');
        box.dataset.tone = 'error';
        box.textContent = `${t.entitiesError} (${
          error instanceof Error ? error.message : 'Error'
        })`;
        alertsEl.appendChild(box);
      }
      if (!catalog && gridEl) {
        const empty = el('div', 'fin-empty');
        empty.textContent = t.entitiesError;
        gridEl.replaceChildren(empty);
      }
    } finally {
      isLoading = false;
      if (refreshBtn) refreshBtn.disabled = false;
    }
  };

  searchInput?.addEventListener('input', renderCatalog);
  typeSelect?.addEventListener('change', renderCatalog);
  currencySelect?.addEventListener('change', renderCatalog);
  opSelect?.addEventListener('change', renderCatalog);
  onlyMineCheckbox?.addEventListener('change', renderCatalog);
  refreshBtn?.addEventListener('click', () => {
    void fetchCatalog(true);
  });

  return {
    ensureLoaded: async () => {
      if (!catalog) await fetchCatalog(false);
      else renderCatalog();
    },
    refresh: async () => {
      await fetchCatalog(true);
    },
    syncSelectedPlatforms: () => {
      if (catalog && onlyMineCheckbox?.checked) {
        renderCatalog();
      }
    },
  };
}
