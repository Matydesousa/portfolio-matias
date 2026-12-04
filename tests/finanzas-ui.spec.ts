import { test, expect } from '@playwright/test';
import type {
  EntitiesCatalogSnapshot,
  HistoricalSnapshot,
  MarketSnapshot,
} from '../src/lib/finanzas/types';

function createMockEntities(): EntitiesCatalogSnapshot {
  const now = '2026-12-04T18:00:00.000Z';
  return {
    fetchedAt: now,
    nextRefreshAt: '2026-12-05T18:00:00.000Z',
    cached: false,
    refreshIntervalHours: 24,
    uvaValue: 2229.3,
    uvaDate: '2026-12-05',
    sources: {
      comparadolar: { ok: true, status: 'live', updatedAt: now },
    },
    entities: [
      {
        id: 'brubank',
        slug: 'brubank',
        name: 'Brubank',
        logoUrl: null,
        kind: 'bank',
        officialUrl: 'https://www.brubank.com/',
        supportedCurrencies: ['ARS', 'USD'],
        supportedOperations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
        arcaReporting: {
          scope: 'local_50m',
          monthlyThresholdArs: 50_000_000,
          monthlyShortEs: '$ 50 M/mes (PH)',
          monthlyShortEn: 'ARS 50M/mo (Ind.)',
          dailyShortEs: 'Sin tope diario',
          dailyShortEn: 'No daily cap',
          detailEs:
            'Entidad bancaria local: ARCA RG 5699/2025 informa desde $ 50.000.000/mes (PH). ARCA no fija tope diario.',
          detailEn:
            'Local bank: ARCA RG 5699/2025 reports from ARS 50,000,000/month (Ind.). ARCA sets no daily cap.',
        },
        limits: {
          perOperation: {
            status: 'personalized',
            valueEs: 'Personalizado según perfil',
            valueEn: 'Personalized by profile',
            sourceKind: 'docs',
          },
          daily: {
            status: 'documented',
            valueEs:
              'Piso BCRA 15.000 UVAs (~$ 33,4 M ARS)/día (ampliable según cuenta)',
            valueEn:
              'BCRA 15,000 UVA (~ARS 33.4M)/day floor (expandable by account)',
            shortEs: '~$ 33,4 M ARS · US$ 12.5k',
            shortEn: '~ARS 33.4M · US$ 12.5k',
            sourceKind: 'bcra_normative',
          },
          weekly: {
            status: 'not_published',
            valueEs: 'No publicado',
            valueEn: 'Not disclosed',
            sourceKind: 'unavailable',
          },
          monthly: {
            status: 'personalized',
            valueEs: 'Según ingresos declarados (ampliable con respaldo)',
            valueEn: 'Based on declared income (expandable with proof)',
            shortEs: 'Personalizado (ampliable)',
            shortEn: 'Custom (expandable)',
            sourceKind: 'docs',
          },
          annual: {
            status: 'documented',
            valueEs: 'Referencia anual base US$ 100.000 (ampliable)',
            valueEn: 'Baseline annual limit US$ 100,000 (expandable)',
            shortEs: 'US$ 100.000 (base)',
            shortEn: 'US$ 100,000 (base)',
            sourceKind: 'docs',
          },
          deposits: {
            status: 'personalized',
            valueEs: 'Personalizado',
            valueEn: 'Personalized',
            sourceKind: 'docs',
          },
          withdrawals: {
            status: 'personalized',
            valueEs: 'Personalizado',
            valueEn: 'Personalized',
            sourceKind: 'docs',
          },
          transfers: {
            status: 'documented',
            valueEs: '15.000 UVAs / US$ 12.500 diarios',
            valueEn: '15,000 UVAs / US$ 12,500 daily',
            sourceKind: 'bcra_normative',
          },
          conversions: {
            status: 'personalized',
            valueEs: 'Sujeto a normativa BCRA',
            valueEn: 'Subject to BCRA FX rules',
            sourceKind: 'docs',
          },
        },
        commissionsEs: 'Spread en app; CBU gratuito.',
        commissionsEn: 'Spread in app; free CBU.',
        hoursLabel: '24/7',
        is24x7: true,
        conditionsEs: 'Solo para clientes Ultra.',
        conditionsEn: 'Ultra tier only.',
        verificationEs: 'DNI y biometría.',
        verificationEn: 'ID and biometrics.',
        sourceName: 'Centro de Ayuda Brubank',
        sourceUrl: 'https://help.brubank.com/',
        sourceType: 'official_docs',
        updatedAt: now,
        apiEnriched: false,
        comparadolarSlugs: ['brubank-ultra'],
        criptoyaSlugs: [],
      },
      {
        id: 'binance',
        slug: 'binance',
        name: 'Binance / Binance P2P',
        logoUrl: null,
        kind: 'exchange',
        officialUrl: 'https://www.binance.com/',
        supportedCurrencies: ['ARS', 'USD', 'USDT'],
        supportedOperations: ['crypto_trade', 'p2p', 'deposit_withdraw'],
        arcaReporting: {
          scope: 'psav_local_50m',
          monthlyThresholdArs: 50_000_000,
          monthlyShortEs: '$ 50 M/mes (PSAV)',
          monthlyShortEn: 'ARS 50M/mo (PSAV)',
          dailyShortEs: 'Sin tope diario',
          dailyShortEn: 'No daily cap',
          detailEs:
            'Plataforma cripto con operatoria local / PSAV: ARCA RG 5699/2025 desde $ 50.000.000/mes. Sin tope diario ARCA.',
          detailEn:
            'Crypto platform operating locally / PSAV: ARCA RG 5699/2025 from ARS 50,000,000/month. No daily ARCA cap.',
        },
        limits: {
          perOperation: {
            status: 'api_live',
            valueEs: 'Spot USDT/ARS: mín. 1 USDT / $ 2000 ARS',
            valueEn: 'Spot USDT/ARS: min 1 USDT / ARS 2000',
            sourceKind: 'api',
          },
          daily: {
            status: 'personalized',
            valueEs: 'Según nivel KYC',
            valueEn: 'Per KYC tier',
            sourceKind: 'docs',
          },
          weekly: {
            status: 'not_published',
            valueEs: 'No publicado',
            valueEn: 'Not disclosed',
            sourceKind: 'unavailable',
          },
          monthly: {
            status: 'personalized',
            valueEs: 'Según nivel KYC',
            valueEn: 'Per KYC tier',
            sourceKind: 'docs',
          },
          annual: {
            status: 'not_published',
            valueEs: 'No publicado',
            valueEn: 'Not disclosed',
            sourceKind: 'unavailable',
          },
          deposits: {
            status: 'personalized',
            valueEs: 'On-chain sin tope publicado',
            valueEn: 'On-chain without public cap',
            sourceKind: 'docs',
          },
          withdrawals: {
            status: 'personalized',
            valueEs: 'Según nivel KYC',
            valueEn: 'Per KYC tier',
            sourceKind: 'docs',
          },
          transfers: {
            status: 'documented',
            valueEs: 'Interna o on-chain',
            valueEn: 'Internal or on-chain',
            sourceKind: 'docs',
          },
          conversions: {
            status: 'personalized',
            valueEs: 'Según libro',
            valueEn: 'Per order book',
            sourceKind: 'docs',
          },
        },
        commissionsEs: 'Spot 0,1%; P2P 0% taker.',
        commissionsEn: 'Spot 0.1%; P2P 0% taker.',
        hoursLabel: '24/7',
        is24x7: true,
        conditionsEs: 'Spot y P2P.',
        conditionsEn: 'Spot & P2P.',
        verificationEs: 'KYC obligatorio.',
        verificationEn: 'Mandatory KYC.',
        sourceName: 'Binance Public API',
        sourceUrl: 'https://www.binance.com/en/fee/trading',
        sourceType: 'official_api',
        updatedAt: now,
        apiEnriched: true,
        comparadolarSlugs: ['binance'],
        criptoyaSlugs: ['binance', 'binancep2p'],
      },
    ],
    regulations: [
      {
        id: 'bcra-transfer-ars',
        authority: 'BCRA',
        category: 'operational_limit',
        titleEs: 'Transferencias inmediatas en ARS',
        titleEn: 'Immediate ARS transfers',
        summaryEs: 'Piso operativo diario por cuenta.',
        summaryEn: 'Daily per-account operational floor.',
        amountTextEs: '15.000 UVAs diarias',
        amountTextEn: '15,000 UVAs daily',
        noteEs: 'Límite operativo real.',
        noteEn: 'Real operational limit.',
        sourceUrl: 'https://www.bcra.gob.ar/',
        updatedAt: now,
      },
      {
        id: 'arca-mensual',
        authority: 'ARCA',
        category: 'reporting_threshold',
        titleEs: 'Umbral informativo mensual',
        titleEn: 'Monthly reporting threshold',
        summaryEs: 'Parámetro de reporte fiscal mensual.',
        summaryEn: 'Monthly fiscal reporting parameter.',
        amountTextEs: '$ 50.000.000 Personas humanas',
        amountTextEn: '$ 50,000,000 Individuals',
        noteEs: 'NO es un límite operativo.',
        noteEn: 'NOT an operational limit.',
        sourceUrl: 'https://www.afip.gob.ar/',
        updatedAt: now,
      },
    ],
  };
}

function createMockHistory(
  mode: '24h' | '30d' | 'forecast24h' = '24h',
  capitalArs = 1_000_000,
): HistoricalSnapshot {
  const now = Date.parse('2026-12-04T18:00:00.000Z');
  const h = 3600 * 1000;
  const series = [
    {
      timestamp: new Date(now - 2 * h).toISOString(),
      epochMs: now - 2 * h,
      dateAr: '2026-12-04',
      usdOficialAsk: null,
      usdOficialBid: null,
      usdtArsBid: 1735,
      usdtArsAsk: 1752,
      usdtUsdAsk: 1.062,
      gapPct: null,
      profitPct: null,
      profitArs: null,
      isContemporaneous: false,
      missingLegs: ['usd_oficial' as const],
    },
    {
      timestamp: new Date(now - 1 * h).toISOString(),
      epochMs: now - 1 * h,
      dateAr: '2026-12-04',
      usdOficialAsk: 1645,
      usdOficialBid: 1605,
      usdtArsBid: 1752,
      usdtArsAsk: 1765,
      usdtUsdAsk: 1.058,
      gapPct: 6.5,
      profitPct: 0.67,
      profitArs: (capitalArs * 0.67) / 100,
      isContemporaneous: true,
      missingLegs: [],
    },
    {
      timestamp: new Date(now).toISOString(),
      epochMs: now,
      dateAr: '2026-12-04',
      usdOficialAsk: 1645,
      usdOficialBid: 1605,
      usdtArsBid: 1755,
      usdtArsAsk: 1768,
      usdtUsdAsk: 1.056,
      gapPct: 6.69,
      profitPct: 1.03,
      profitArs: (capitalArs * 1.03) / 100,
      isContemporaneous: true,
      missingLegs: [],
    },
  ];

  const hourlyPoints = [4, 8, 12, 16, 20, 24].map((offsetHours) => ({
    epochMs: now + offsetHours * h,
    timestamp: new Date(now + offsetHours * h).toISOString(),
    offsetHours,
    expectedProfitPct: 0.88,
    lowProfitPct: 0.35,
    highProfitPct: 1.41,
    expectedProfitArs: (capitalArs * 0.88) / 100,
    lowProfitArs: (capitalArs * 0.35) / 100,
    highProfitArs: (capitalArs * 1.41) / 100,
    expectedUsdAsk: 1645,
    expectedUsdtUsdAsk: 1.057,
    expectedUsdtArsBid: 1754,
  }));

  return {
    fetchedAt: new Date(now).toISOString(),
    mode,
    capitalArs,
    selectedBank: 'brubank-ultra',
    selectedExchange: 'fiwind',
    collectionStatus: {
      intradaySamplesCount: 3,
      completedDaysCount: 1,
      totalDaysCount: 2,
      targetDays: 30,
      lastSampleAt: new Date(now).toISOString(),
      storageMode: 'kv',
    },
    overview: {
      daily24h: {
        avgProfitPct: 0.85,
        avgProfitArs: (capitalArs * 0.85) / 100,
        maxProfitPct: 1.03,
        positivePct: 100,
        observations: 2,
      },
      monthly30d: {
        avgProfitPct: 0.72,
        avgProfitArs: (capitalArs * 0.72) / 100,
        maxProfitPct: 1.03,
        positivePct: 85,
        observations: 2,
      },
      forecast24h: {
        expectedProfitPct: 0.88,
        expectedProfitArs: (capitalArs * 0.88) / 100,
        lowProfitPct: 0.35,
        highProfitPct: 1.41,
        positiveProbabilityPct: 92,
        trend: 'rising',
        confidence: 'medium',
      },
    },
    availableBanks: [{ slug: 'brubank-ultra', name: 'Brubank' }],
    availableExchanges: [{ slug: 'fiwind', name: 'Fiwind' }],
    series,
    stats: {
      totalSlots: 3,
      validArbitrageSlots: 2,
      missingUsdSlots: 1,
      missingUsdtArsSlots: 0,
      missingUsdtUsdSlots: 0,
      coveragePct: 66.7,
      avgProfitPct: 0.85,
      maxProfitPct: 1.03,
      maxProfitAt: new Date(now).toISOString(),
      minProfitPct: 0.67,
      minProfitAt: new Date(now - 1 * h).toISOString(),
      positiveObservations: 2,
      positivePct: 100,
      avgGapPct: 6.595,
      latestGapPct: 6.69,
      avgProfitArs: (capitalArs * 0.85) / 100,
      maxProfitArs: (capitalArs * 1.03) / 100,
    },
    forecast: {
      hasEnoughData: true,
      expectedProfitPct: 0.88,
      expectedProfitArs: (capitalArs * 0.88) / 100,
      lowProfitPct: 0.35,
      highProfitPct: 1.41,
      lowProfitArs: (capitalArs * 0.35) / 100,
      highProfitArs: (capitalArs * 1.41) / 100,
      positiveProbabilityPct: 92,
      trend: 'rising',
      confidence: 'medium',
      samplesUsed: 3,
      daysUsed: 2,
      bestWindowArt: {
        label: '12:00–16:00 ART',
        avgProfitPct: 0.91,
        samples: 2,
      },
      hourlyPoints,
    },
    comparisons: [
      {
        bankSlug: 'brubank-ultra',
        bankName: 'Brubank',
        exchangeSlug: 'fiwind',
        exchangeName: 'Fiwind',
        validObservations: 2,
        coveragePct: 66.7,
        avgUsdAsk: 1645,
        avgUsdtUsdAsk: 1.057,
        avgUsdtArsBid: 1753.5,
        avgGapPct: 6.595,
        avgProfitPct: 0.85,
        maxProfitPct: 1.03,
        positivePct: 100,
      },
    ],
  };
}

function createMockSnapshot(capitalArs = 1_000_000): MarketSnapshot {
  const nowIso = '2026-12-04T15:30:00.000Z';
  const officialUsd = [
    {
      slug: 'brubank',
      name: 'Brubank',
      ask: 1620,
      bid: 1595,
      isBank: true,
      is24x7: true,
      hours: null,
      hoursLabel: '24/7',
      marketStatus: 'open' as const,
      lastSeenAt: '2026-12-04T15:29:45.000Z',
      ageSeconds: 15,
      isStale: false,
      url: 'https://www.brubank.com/',
    },
    {
      slug: 'banco-nacion',
      name: 'Banco Nación',
      ask: 1605,
      bid: 1580,
      isBank: true,
      is24x7: false,
      hours: { open: '10:00', close: '17:00' },
      hoursLabel: '10:00–17:00 ART',
      marketStatus: 'closed' as const,
      lastSeenAt: '2026-12-04T15:29:40.000Z',
      ageSeconds: 20,
      isStale: false,
      url: 'https://bna.com.ar/',
    },
    {
      slug: 'banco-supervielle',
      name: 'Banco Supervielle',
      ask: 1570,
      bid: 1520,
      isBank: true,
      is24x7: false,
      hours: { open: '10:00', close: '17:00' },
      hoursLabel: '10:00–17:00 ART',
      marketStatus: 'open' as const,
      lastSeenAt: '2026-12-04T14:00:00.000Z',
      ageSeconds: 5400,
      isStale: true,
      url: 'https://www.supervielle.com.ar/',
    },
  ];

  const usdtUsd = [
    {
      slug: 'fiwind',
      name: 'Fiwind',
      ask: 1.055,
      totalAsk: 1.055,
      bid: 1.045,
      totalBid: 1.045,
      time: 1796398180,
      ageSeconds: 20,
      isStale: false,
      isAging: false,
      hasLiquidity: true,
      usdDepositMethod: 'cbu_ar' as const,
      arsWithdrawMethod: 'cvu_cbu' as const,
      url: 'https://www.fiwind.io/',
    },
    {
      slug: 'lemoncash',
      name: 'Lemon Cash',
      ask: 1.06,
      totalAsk: 1.063,
      bid: 1.04,
      totalBid: 1.038,
      time: 1796398170,
      ageSeconds: 30,
      isStale: false,
      isAging: false,
      hasLiquidity: true,
      usdDepositMethod: 'cbu_ar' as const,
      arsWithdrawMethod: 'cvu_cbu' as const,
      url: 'https://www.lemon.me/',
    },
  ];

  const usdtArs = [
    {
      slug: 'letsbit',
      name: "Let'sBit",
      ask: 1768,
      totalAsk: 1768,
      bid: 1755,
      totalBid: 1755,
      time: 1796398185,
      ageSeconds: 15,
      isStale: false,
      isAging: false,
      hasLiquidity: true,
      usdDepositMethod: 'cbu_ar' as const,
      arsWithdrawMethod: 'cvu_cbu' as const,
      url: 'https://letsbit.io/',
    },
    {
      slug: 'fiwind',
      name: 'Fiwind',
      ask: 1752,
      totalAsk: 1752,
      bid: 1737,
      totalBid: 1737,
      time: 1796398180,
      ageSeconds: 20,
      isStale: false,
      isAging: false,
      hasLiquidity: true,
      usdDepositMethod: 'cbu_ar' as const,
      arsWithdrawMethod: 'cvu_cbu' as const,
      url: 'https://www.fiwind.io/',
    },
  ];

  return {
    fetchedAt: nowIso,
    capitalArs,
    volumeUsdt: Math.round(capitalArs / 1620),
    referenceUsdAsk: 1620,
    cached: false,
    sources: {
      comparadolar: { ok: true, status: 'live', updatedAt: nowIso },
      usdtUsd: { ok: true, status: 'live', updatedAt: nowIso },
      usdtArs: { ok: true, status: 'live', updatedAt: nowIso },
      fees: { ok: true, status: 'live', updatedAt: nowIso },
    },
    officialUsd,
    usdtUsd,
    usdtArs,
    usdtFees: {
      fiwind: { POLYGON: { withdraw: 0.5, time: 1796398100 } },
      letsbit: { POLYGON: { withdraw: 0.5, time: 1796398100 } },
      lemoncash: { POLYGON: { withdraw: 1, time: 1796398100 } },
    },
    opportunities: [],
  };
}

test('navbar: icono de finanzas visible sin desbordamiento en escritorio y móvil', async ({
  page,
}) => {
  for (const route of ['/', '/en/']) {
    for (const [width, zoom] of [
      [320, 1],
      [390, 2],
      [1440, 1],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      if (zoom === 2) {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
      }
      const trigger = page.locator('[data-finance-trigger]');
      await expect(trigger).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
});

test('acceso privado: modal de contraseña, validaciones, bloqueo y login exitoso', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: false, configured: true }),
    }),
  );

  let attempt = 0;
  await page.route('**/api/auth/login', async (route) => {
    attempt++;
    const body = route.request().postDataJSON() as { password?: string };
    if (body.password === 'secreta-ok') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          expiresAt: Date.now() + 3600000,
        }),
      });
      return;
    }
    if (attempt >= 2) {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'Demasiados intentos fallidos. Volvé a intentar en 15 min.',
        }),
      });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({
        error: 'Contraseña incorrecta. Intentos restantes: 4.',
      }),
    });
  });

  await page.route('**/api/finanzas/snapshot*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(createMockSnapshot()),
    }),
  );

  await page.goto('/');
  await page.locator('[data-finance-trigger]').click();

  const dialog = page.locator('#finance-auth-dialog');
  await expect(dialog).toBeVisible();
  const input = page.locator('#finance-password');
  await expect(input).toBeFocused();

  // Mostrar y ocultar contraseña
  await page.locator('[data-toggle-password]').click();
  await expect(input).toHaveAttribute('type', 'text');
  await page.locator('[data-toggle-password]').click();
  await expect(input).toHaveAttribute('type', 'password');

  // Contraseña incorrecta -> 401
  await input.fill('mala-1');
  await page.locator('.finance-auth-submit').click();
  await expect(page.locator('#finance-auth-error')).toContainText(
    'Contraseña incorrecta',
  );
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  // Segundo fallo mockeado -> 429
  await input.fill('mala-2');
  await page.locator('.finance-auth-submit').click();
  await expect(page.locator('#finance-auth-error')).toContainText(
    'Demasiados intentos',
  );

  // Cerrar con Escape y reabrir mediante ?finanzas=auth
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.goto('/?finanzas=auth');
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#finance-auth-error')).toContainText(
    'Iniciá sesión',
  );

  // Login exitoso
  await input.fill('secreta-ok');
  await page.locator('.finance-auth-submit').click();
  await expect(page).toHaveURL(/\/finanzas/);
  await expect(
    page.getByRole('heading', { name: 'Finanzas de Mercado' }),
  ).toBeVisible();
});

test('dashboard /finanzas: mejor oportunidad, recálculo de capital, plataformas, auto-refresh y logout', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-12-04T15:30:00Z') });

  let snapshotCalls = 0;
  let lastRequestedCapital = '';
  let logoutCalled = false;

  await page.route('**/api/finanzas/snapshot*', (route) => {
    snapshotCalls++;
    const url = new URL(route.request().url());
    lastRequestedCapital = url.searchParams.get('capital') ?? '';
    const cap = Number(lastRequestedCapital) || 1_000_000;
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(createMockSnapshot(cap)),
    });
  });

  await page.route('**/api/auth/logout', (route) => {
    logoutCalled = true;
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ authenticated: false }),
    });
  });

  await page.goto('/finanzas');
  await expect(
    page.getByRole('heading', { name: 'Finanzas de Mercado' }),
  ).toBeVisible();

  // En /finanzas la barra conserva mds., las 3 secciones y ES/EN (sin links del portfolio ni icono moneda)
  await expect(page.locator('.site-header .brand')).toBeVisible();
  await expect(page.locator('.site-header .brand')).toHaveAttribute(
    'href',
    '/',
  );
  await expect(page.locator('.site-header .fin-top-nav button')).toHaveCount(3);
  await expect(
    page.locator('.site-header [data-fin-section="historico"]'),
  ).toHaveText('Estadísticas');
  await expect(
    page.locator('.site-header [data-fin-section="mercado"]'),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.site-header [data-finance-trigger]')).toHaveCount(
    0,
  );
  await expect(page.locator('.site-header .language-switch a')).toHaveCount(2);

  // Mejor oportunidad: Brubank -> Fiwind -> Let'sBit (excluye banco cerrado y stale)
  const bestCard = page.locator('.fin-best-card');
  await expect(bestCard).toContainText('Brubank');
  await expect(bestCard).toContainText('Fiwind');
  await expect(bestCard).toContainText("Let'sBit");
  await expect(bestCard).toContainText('POLYGON');
  await expect(page.locator('#fin-opps-count')).toContainText('4 rutas');

  // Tabs y orden de cotizaciones: por defecto Abierto vigente -> Cerrado -> Desactualizado al final
  const oficialRows = page.locator('#fin-table-oficial tbody tr');
  await expect(oficialRows.nth(0)).toContainText('Brubank');
  await expect(oficialRows.nth(1)).toContainText('Banco Nación');
  await expect(oficialRows.nth(2)).toContainText('Banco Supervielle');
  await expect(page.locator('#fin-table-oficial')).toContainText('Cerrado');

  // Toggle "Mejores precios": ordena estrictamente por precio sin importar Abierto/Cerrado/Desactualizado
  const bestPriceBtn = page.locator('#fin-markets-best-price');
  await expect(bestPriceBtn).toHaveAttribute('aria-pressed', 'false');
  await bestPriceBtn.click();
  await expect(bestPriceBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(oficialRows.nth(0)).toContainText('Banco Supervielle');
  await expect(oficialRows.nth(1)).toContainText('Banco Nación');
  await expect(oficialRows.nth(2)).toContainText('Brubank');
  await bestPriceBtn.click();
  await expect(bestPriceBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(oficialRows.nth(0)).toContainText('Brubank');

  await page.getByRole('tab', { name: 'USDT / USD' }).click();
  await expect(page.locator('#fin-table-usdt-usd')).toBeVisible();
  await expect(page.locator('#fin-table-usdt-usd')).toContainText('Fiwind');
  await page.getByRole('tab', { name: 'USDT / ARS' }).click();
  await expect(page.locator('#fin-table-usdt-ars')).toBeVisible();

  // Cambiar capital con preset
  await page.getByRole('button', { name: '$ 2.000.000' }).click();
  await expect(bestCard).toContainText('2.000.000,00');
  await page.clock.runFor(700);
  await expect.poll(() => lastRequestedCapital).toBe('2000000');

  // Filtrar plataformas del usuario: desmarcar todas -> estado vacío
  await page.locator('.fin-platforms-details summary').click();
  await page.locator('#fin-platforms-none').click();
  await expect(bestCard).toContainText(
    'No se encontraron oportunidades disponibles',
  );
  await page.locator('#fin-platforms-all').click();
  await expect(bestCard).toContainText('Brubank');

  // Actualización manual
  const beforeManual = snapshotCalls;
  await page.locator('#fin-refresh-btn').click();
  await expect.poll(() => snapshotCalls).toBeGreaterThan(beforeManual);
  await expect(page.locator('#fin-refresh-btn')).toBeEnabled();

  // Auto-actualización a los 60 segundos
  const beforeAuto = snapshotCalls;
  await page.clock.fastForward(60_500);
  await expect.poll(() => snapshotCalls).toBeGreaterThan(beforeAuto);

  // Sin desbordamiento horizontal en móvil y escritorio
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `overflow en ${width}px`,
    ).toBeLessThanOrEqual(width);
  }

  // Cerrar sesión
  await page.locator('#fin-logout-btn').click();
  await expect.poll(() => logoutCalled).toBe(true);
  await expect(page).toHaveURL(/\/$/);
});

test('dashboard /finanzas: estado de error ante fallo de API', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/finanzas/snapshot*', (route) =>
    route.fulfill({
      status: 502,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Upstream down' }),
    }),
  );

  await page.goto('/finanzas');
  await expect(page.locator('#fin-alerts')).toContainText(
    'No se pudieron actualizar las cotizaciones',
  );
  await expect(page.locator('#fin-best-container')).toContainText(
    'Sin datos disponibles',
  );
});

test('secciones Entidades e Histórico, filtros, gráficos SVG, ES/EN y responsive', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  let lastMode = '24h';
  await page.route('**/api/finanzas/snapshot*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(createMockSnapshot()),
    }),
  );
  await page.route('**/api/finanzas/entities*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(createMockEntities()),
    }),
  );
  await page.route('**/api/finanzas/history*', (route) => {
    const url = new URL(route.request().url());
    lastMode = url.searchParams.get('mode') ?? '24h';
    const cap = Number(url.searchParams.get('capital')) || 1_000_000;
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        createMockHistory(lastMode as '24h' | '30d' | 'forecast24h', cap),
      ),
    });
  });

  await page.goto('/finanzas');

  // Cambiar a Entidades desde la barra superior y verificar Top entidades más calientes
  await page.locator('.site-header [data-fin-section="entidades"]').click();
  await expect(page.locator('#section-entidades')).toBeVisible();

  // Verificar orden visual: Catálogo -> Normativa ARCA/BCRA -> Top 10/15 al fondo
  const sectionOrderOk = await page.evaluate(() => {
    const ent = document.getElementById('fin-entities-title');
    const reg = document.getElementById('fin-normative-title');
    const hot = document.getElementById('fin-hot-title');
    if (!ent || !reg || !hot) return false;
    return (
      Boolean(
        ent.compareDocumentPosition(reg) & Node.DOCUMENT_POSITION_FOLLOWING,
      ) &&
      Boolean(
        reg.compareDocumentPosition(hot) & Node.DOCUMENT_POSITION_FOLLOWING,
      )
    );
  });
  expect(sectionOrderOk).toBe(true);

  const hotList = page.locator('#fin-hot-list');
  await expect(hotList).toContainText('#1');
  await expect(hotList).toContainText('/100');
  await expect(hotList).toContainText('Fiwind');

  // Top 10/15 en formato de renglones desplegables
  const firstHotRow = hotList.locator('details.fin-hot-row').first();
  await expect(firstHotRow).not.toHaveAttribute('open', '');
  await firstHotRow.locator('summary.fin-hot-row-summary').click();
  await expect(firstHotRow).toHaveAttribute('open', '');
  await firstHotRow.locator('summary.fin-hot-row-summary').click();
  await expect(firstHotRow).not.toHaveAttribute('open', '');

  // Probar controles Top 10 / Top 15 y categorías Bancos / Exchanges
  await page.locator('[data-hot-limit="15"]').click();
  await expect(page.locator('[data-hot-limit="15"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('[data-hot-category="banks"]').click();
  await expect(page.locator('[data-hot-category="banks"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(hotList).toContainText('Brubank');
  await expect(hotList).not.toContainText("Let'sBit");

  await page.locator('[data-hot-category="exchanges"]').click();
  await expect(hotList).toContainText("Let'sBit");
  await expect(hotList).not.toContainText('Brubank');

  await page.locator('[data-hot-category="all"]').click();

  // Renglones desplegables del catálogo: muestran primer límite vinculante (Diario/Mensual/Anual) y horario
  const brubankRow = page.locator(
    '#fin-entities-grid details.fin-entity-row[data-entity-id="brubank"]',
  );
  const binanceRow = page.locator(
    '#fin-entities-grid details.fin-entity-row[data-entity-id="binance"]',
  );
  await expect(brubankRow).not.toHaveAttribute('open', '');
  await expect(binanceRow).not.toHaveAttribute('open', '');
  const brubankSummary = brubankRow.locator('summary.fin-entity-row-summary');
  await expect(brubankSummary).toContainText('Diario:');
  await expect(brubankSummary).toContainText('~$ 33,4 M ARS');
  await expect(brubankSummary).toContainText('Mensual:');
  await expect(brubankSummary).toContainText('$ 50 M (ARCA)');
  await expect(brubankSummary).toContainText('Anual:');
  await expect(brubankSummary).toContainText('US$ 100.000 (base)');
  await expect(brubankSummary).toContainText('24/7');

  // Desplegar: orden limpio ARCA -> Límites completos (sin vacíos not_published) -> Información general
  await brubankSummary.click();
  await expect(brubankRow).toHaveAttribute('open', '');
  const detailOrderOk = await brubankRow.evaluate((row) => {
    const arcaBox = row.querySelector('.fin-entity-arca-box');
    const limitsBox = row.querySelector('.fin-entity-limits-box');
    const generalBox = row.querySelector('.fin-entity-general-box');
    if (!arcaBox || !limitsBox || !generalBox) return false;
    return (
      Boolean(
        arcaBox.compareDocumentPosition(limitsBox) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ) &&
      Boolean(
        limitsBox.compareDocumentPosition(generalBox) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      )
    );
  });
  expect(detailOrderOk).toBe(true);
  await expect(brubankRow).toContainText(
    'Límites de reporte ARCA (RG 5699/2025)',
  );
  await expect(brubankRow).toContainText('Límites operativos completos');
  await expect(brubankRow).toContainText('Información general');
  await expect(brubankRow).toContainText('Comisiones');
  await expect(brubankRow).toContainText(
    'Referencia anual base US$ 100.000 (ampliable)',
  );
  await expect(brubankRow).toContainText('ampliable según cuenta/KYC');
  await expect(brubankRow).toContainText('Sitio oficial: Brubank');
  await expect(brubankRow).not.toContainText('Semanal');
  await brubankSummary.click();
  await expect(brubankRow).not.toHaveAttribute('open', '');

  // Salto rápido "Ver ficha" desde un renglón del Top 10/15 hacia el catálogo superior
  const brubankHotRow = hotList
    .locator('details.fin-hot-row')
    .filter({ hasText: 'Brubank' })
    .first();
  await brubankHotRow.locator('summary.fin-hot-row-summary').click();
  await expect(brubankHotRow).toHaveAttribute('open', '');
  await brubankHotRow.getByRole('button', { name: 'Ver ficha' }).click();
  await expect(page.locator('#fin-ent-search')).toHaveValue('Brubank');
  await expect(brubankRow).toHaveAttribute('open', '');
  await page.locator('#fin-ent-search').fill('');

  await expect(page.locator('#fin-entities-grid')).toContainText('Brubank');
  await expect(page.locator('#fin-entities-grid')).toContainText('Binance');
  await expect(page.locator('#fin-regulations-list')).toContainText('BCRA');
  await expect(page.locator('#fin-regulations-list')).toContainText('ARCA');
  await expect(page.locator('#fin-regulations-list')).toContainText(
    'NO es un límite operativo',
  );
  const guideBox = page.locator('#fin-practical-guide');
  await expect(guideBox).toBeVisible();
  await expect(guideBox).toContainText(
    'Recomendaciones prácticas de referencia',
  );
  await expect(guideBox).toContainText('< $ 35–40 M ARS / mes');
  await expect(guideBox).toContainText('< $ 15–20 M ARS / día');
  await expect(guideBox).toContainText('No reemplaza asesoría contable');

  // Filtrar en Entidades por búsqueda y tipo
  await page.locator('#fin-ent-search').fill('Binance');
  await expect(page.locator('#fin-entities-count')).toContainText('1 / 2');
  await page.locator('#fin-ent-search').fill('');
  await page.locator('#fin-ent-type').selectOption('bank');
  await expect(page.locator('#fin-entities-grid')).toContainText('Brubank');
  await expect(page.locator('#fin-entities-grid')).not.toContainText('Binance');

  // Responsive sin desbordamiento en Entidades (con renglón abierto arriba y abajo en 320px/390px/1440px)
  await hotList
    .locator('details.fin-hot-row')
    .first()
    .locator('summary')
    .click();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }

  // Cambio a inglés /en/finanzas conservando la sección Entidades
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/finanzas\/?\?seccion=entidades/);
  await page.waitForLoadState('load');
  await expect(
    page.getByRole('heading', { name: 'Top hottest market entities' }),
  ).toBeVisible();
  await expect(page.locator('#fin-hot-list')).toContainText('Best route');
  await expect(
    page.locator(
      '#fin-entities-grid details.fin-entity-row[data-entity-id="brubank"] summary.fin-entity-row-summary',
    ),
  ).toContainText('Daily:');
  await expect(
    page.locator(
      '#fin-entities-grid details.fin-entity-row[data-entity-id="brubank"] summary.fin-entity-row-summary',
    ),
  ).toContainText('Monthly:');
  await expect(
    page.locator(
      '#fin-entities-grid details.fin-entity-row[data-entity-id="brubank"] summary.fin-entity-row-summary',
    ),
  ).toContainText('ARS 50M (ARCA)');
  await expect(page.locator('#fin-practical-guide')).toContainText(
    'Practical operating guidelines',
  );

  // Volver a español para continuar con el flujo de Histórico
  await page.getByRole('link', { name: 'Español', exact: true }).click();
  await expect(page).toHaveURL(/\/finanzas\/?\?seccion=entidades/);
  await page.waitForLoadState('load');
  await expect(page.locator('#fin-hot-list')).toContainText('#1');

  // Cambiar a Histórico: vista Diaria (24 h), Mensual (30 d) y Estimativa (+24 h)
  await page.locator('.site-header [data-fin-section="historico"]').click();
  await expect(page.locator('#section-historico')).toBeVisible();
  const overview = page.locator('#fin-history-overview');
  await expect(overview).toContainText('Estadística Diaria (24 h)');
  await expect(overview).toContainText('Estadística Mensual (30 d)');
  await expect(overview).toContainText('Estimativa próximas 24 h');
  await expect(overview).toContainText('2/30 días reales acumulados');
  await expect(page.locator('#fin-history-kpis')).toContainText('1,03 %');
  await expect(page.locator('#fin-history-alerts')).toContainText('KV');
  await expect(page.locator('#fin-history-alerts')).toContainText(
    'Tramos sin cotización simultánea',
  );
  await expect(page.locator('#fin-chart-quotes svg')).toBeVisible();
  await expect(page.locator('#fin-chart-usdtusd svg')).toBeVisible();
  await expect(page.locator('#fin-chart-profit svg')).toBeVisible();
  await expect(page.locator('#fin-history-comparisons')).toContainText(
    'Brubank → Fiwind',
  );

  // Cambiar a Mensual (30 d) y Estimativa (+24 h)
  await page.locator('[data-history-mode="30d"]').click();
  await expect.poll(() => lastMode).toBe('30d');
  await expect(page.locator('#fin-history-alerts')).toContainText(
    '2/30 día(s) acumulados',
  );

  await page.locator('[data-history-mode="forecast24h"]').click();
  await expect.poll(() => lastMode).toBe('forecast24h');
  await expect(page.locator('#fin-history-kpis')).toContainText('+0,88 %');
  await expect(page.locator('#fin-history-kpis')).toContainText(
    '12:00–16:00 ART',
  );
  await expect(page.locator('#fin-chart-profit svg')).toBeVisible();

  // Responsive sin desbordamiento en Histórico
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }

  // Cambio a inglés /en/finanzas conservando la sección
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/finanzas/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('heading', { name: 'Market Finance' }),
  ).toBeVisible();
  await expect(page.locator('#section-historico')).toBeVisible();
  await expect(
    page.locator('.site-header [data-fin-section="historico"]'),
  ).toHaveText('Statistics');
  await expect(page.locator('#fin-history-overview')).toContainText(
    'Next 24h Forecast',
  );
});
