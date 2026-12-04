import { test, expect } from '@playwright/test';
import type { MarketSnapshot } from '../src/lib/finanzas/types';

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

  // En /finanzas la barra solo conserva mds. para volver al inicio
  await expect(page.locator('.site-header .brand')).toBeVisible();
  await expect(page.locator('.site-header .brand')).toHaveAttribute(
    'href',
    '/',
  );
  await expect(page.locator('.site-header nav')).toHaveCount(0);
  await expect(page.locator('.site-header [data-finance-trigger]')).toHaveCount(
    0,
  );
  await expect(page.locator('.site-header .language-switch')).toHaveCount(0);

  // Mejor oportunidad: Brubank -> Fiwind -> Let'sBit (excluye banco cerrado y stale)
  const bestCard = page.locator('.fin-best-card');
  await expect(bestCard).toContainText('Brubank');
  await expect(bestCard).toContainText('Fiwind');
  await expect(bestCard).toContainText("Let'sBit");
  await expect(bestCard).toContainText('POLYGON');
  await expect(page.locator('#fin-opps-count')).toContainText('4 rutas');

  // Tabs de cotizaciones
  await expect(page.locator('#fin-table-oficial')).toContainText(
    'Banco Nación',
  );
  await expect(page.locator('#fin-table-oficial')).toContainText('Cerrado');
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
