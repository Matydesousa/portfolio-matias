import { test, expect } from '@playwright/test';
import {
  bucketVolumeUsdt,
  computeArbitrageOpportunities,
  evaluateBuenosAiresMarketStatus,
  resolveCryptoTransfer,
} from '../src/lib/finanzas/arbitrage';
import {
  formatArs,
  formatBuenosAiresDateTime,
  formatPct,
  parseArgentineNumber,
} from '../src/lib/finanzas/format';
import type {
  CryptoQuote,
  OfficialUsdQuote,
  UsdtFeesMap,
} from '../src/lib/finanzas/types';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSessionToken,
  isAuthConfigured,
  isSameOriginRequest,
  verifyPassword,
  verifySessionToken,
} from '../worker/auth';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordFailedLogin,
  resetRateLimitStoreForTests,
} from '../worker/rate-limit';

function makeBank(overrides: Partial<OfficialUsdQuote> = {}): OfficialUsdQuote {
  return {
    slug: 'brubank',
    name: 'Brubank',
    ask: 1630,
    bid: 1600,
    isBank: true,
    is24x7: true,
    hours: null,
    hoursLabel: '24/7',
    marketStatus: 'open',
    lastSeenAt: '2026-12-04T15:00:00.000Z',
    ageSeconds: 20,
    isStale: false,
    url: 'https://www.brubank.com/',
    ...overrides,
  };
}

function makeCrypto(overrides: Partial<CryptoQuote> = {}): CryptoQuote {
  return {
    slug: 'fiwind',
    name: 'Fiwind',
    ask: 1.055,
    totalAsk: 1.06,
    bid: 1.045,
    totalBid: 1.04,
    time: 1796399000,
    ageSeconds: 15,
    isStale: false,
    isAging: false,
    hasLiquidity: true,
    usdDepositMethod: 'cbu_ar',
    arsWithdrawMethod: 'cvu_cbu',
    url: 'https://www.fiwind.io/',
    ...overrides,
  };
}

test('motor de arbitraje: calcula circuito ARS → USD → USDT → ARS sin doble comisión', () => {
  const bank = makeBank({ slug: 'icbc', name: 'ICBC', ask: 1600 });
  const fiwindUsd = makeCrypto({
    slug: 'fiwind',
    name: 'Fiwind',
    ask: 1.05,
    totalAsk: 1.06,
  });
  const fiwindArs = makeCrypto({
    slug: 'fiwind',
    name: 'Fiwind',
    bid: 1760,
    totalBid: 1750,
  });
  const letsbitArs = makeCrypto({
    slug: 'letsbit',
    name: "Let'sBit",
    bid: 1755,
    totalBid: 1755,
  });
  const fees: UsdtFeesMap = {
    fiwind: {
      POLYGON: { withdraw: 0.5, time: 1796399000 },
      TRON: { withdraw: 3, time: 1796399000 },
    },
    letsbit: {
      POLYGON: { withdraw: 0.5, time: 1796399000 },
      TRON: { withdraw: 2, time: 1796399000 },
    },
  };

  const results = computeArbitrageOpportunities({
    officialUsd: [bank],
    usdtUsd: [fiwindUsd],
    usdtArs: [fiwindArs, letsbitArs],
    usdtFees: fees,
    options: { capitalArs: 1_600_000 },
  });

  expect(results).toHaveLength(2);

  const samePlatform = results.find((r) => r.sellUsdt.slug === 'fiwind')!;
  expect(samePlatform.usdAcquired).toBeCloseTo(1000, 6);
  expect(samePlatform.usdtAcquiredGross).toBeCloseTo(1000 / 1.06, 6);
  expect(samePlatform.withdrawFeeUsdt).toBe(0);
  expect(samePlatform.additionalCostsArs).toBe(0);
  expect(samePlatform.finalArs).toBeCloseTo((1000 / 1.06) * 1750, 2);
  expect(samePlatform.cryptoTransferType).toBe('same_platform');

  const crossPlatform = results.find((r) => r.sellUsdt.slug === 'letsbit')!;
  expect(crossPlatform.cryptoTransferType).toBe('onchain');
  expect(crossPlatform.transferNetwork).toBe('POLYGON');
  expect(crossPlatform.withdrawFeeUsdt).toBe(0.5);
  expect(crossPlatform.usdtNet).toBeCloseTo(1000 / 1.06 - 0.5, 6);
  expect(crossPlatform.additionalCostsArs).toBeCloseTo(0.5 * 1755, 2);
  expect(crossPlatform.finalArs).toBeCloseTo((1000 / 1.06 - 0.5) * 1755, 2);
  // Debe estar ordenado por rentabilidad descendente.
  expect(results[0].profitPct).toBeGreaterThanOrEqual(results[1].profitPct);
});

test('motor de arbitraje: detecta transferencias internas, excluye sin liquidez y filtra plataformas', () => {
  const bank1 = makeBank({ slug: 'brubank', name: 'Brubank', ask: 1620 });
  const bank2 = makeBank({
    slug: 'banco-nacion',
    name: 'Banco Nación',
    ask: 1600,
    is24x7: false,
    marketStatus: 'closed',
    hoursLabel: '10:00–17:00 ART',
  });
  const staleBank = makeBank({
    slug: 'banco-stale',
    name: 'Banco Viejo',
    ask: 1500,
    isStale: true,
  });

  const buyInternal = makeCrypto({
    slug: 'lemoncash',
    name: 'Lemon Cash',
    totalAsk: 1.05,
    usdDepositMethod: 'cbu_ar',
  });
  const sellInternal = makeCrypto({
    slug: 'lemoncashp2p',
    name: 'Lemon P2P',
    totalBid: 1750,
    arsWithdrawMethod: 'p2p',
  });
  const noLiquidity = makeCrypto({
    slug: 'okexp2p',
    name: 'OKX P2P',
    totalAsk: 0,
    hasLiquidity: false,
    usdDepositMethod: 'p2p',
  });

  const transfer = resolveCryptoTransfer('lemoncash', 'lemoncashp2p', {});
  expect(transfer).toEqual({
    type: 'internal',
    network: 'Interna',
    feeUsdt: 0,
    compatible: true,
  });

  const operableOnly = computeArbitrageOpportunities({
    officialUsd: [bank1, bank2, staleBank],
    usdtUsd: [buyInternal, noLiquidity],
    usdtArs: [sellInternal],
    usdtFees: {},
    options: { capitalArs: 1_000_000, onlyOperableNow: true },
  });
  expect(operableOnly).toHaveLength(1);
  expect(operableOnly[0].bank.slug).toBe('brubank');

  const filteredByAccount = computeArbitrageOpportunities({
    officialUsd: [bank1, bank2],
    usdtUsd: [buyInternal],
    usdtArs: [sellInternal],
    usdtFees: {},
    options: {
      capitalArs: 1_000_000,
      onlyOperableNow: false,
      selectedBanks: ['banco-nacion'],
      selectedExchanges: ['lemoncash', 'lemoncashp2p'],
    },
  });
  expect(filteredByAccount).toHaveLength(1);
  expect(filteredByAccount[0].bank.slug).toBe('banco-nacion');
  expect(filteredByAccount[0].hasClosedMarket).toBe(true);

  const emptySelection = computeArbitrageOpportunities({
    officialUsd: [bank1, bank2],
    usdtUsd: [buyInternal],
    usdtArs: [sellInternal],
    usdtFees: {},
    options: {
      capitalArs: 1_000_000,
      selectedBanks: [],
      selectedExchanges: [],
    },
  });
  expect(emptySelection).toHaveLength(0);
});

test('horarios de Buenos Aires y bucketing de volumen USDT', () => {
  // 2026-12-04 14:00:00Z = 11:00 ART (viernes abierto)
  const fridayMorning = Date.parse('2026-12-04T14:00:00.000Z');
  expect(
    evaluateBuenosAiresMarketStatus(
      false,
      { open: '10:00', close: '17:00' },
      fridayMorning,
    ).status,
  ).toBe('open');

  // 2026-12-04 21:00:00Z = 18:00 ART (viernes cerrado)
  const fridayEvening = Date.parse('2026-12-04T21:00:00.000Z');
  expect(
    evaluateBuenosAiresMarketStatus(
      false,
      { open: '10:00', close: '17:00' },
      fridayEvening,
    ).status,
  ).toBe('closed');

  // 2026-12-05 14:00:00Z = 11:00 ART (sábado cerrado salvo 24x7)
  const saturday = Date.parse('2026-12-05T14:00:00.000Z');
  expect(
    evaluateBuenosAiresMarketStatus(
      false,
      { open: '10:00', close: '17:00' },
      saturday,
    ).status,
  ).toBe('closed');
  expect(evaluateBuenosAiresMarketStatus(true, null, saturday).status).toBe(
    'open',
  );

  expect(bucketVolumeUsdt(5)).toBe(10);
  expect(bucketVolumeUsdt(623)).toBe(600);
  expect(bucketVolumeUsdt(2340)).toBe(2300);
});

test('formateo argentino y parseo de montos', () => {
  expect(formatArs(1234567.89)).toContain('1.234.567,89');
  expect(formatPct(1.25)).toBe('+1,25 %');
  expect(formatPct(-0.5)).toBe('-0,50 %');
  expect(formatBuenosAiresDateTime('2026-12-04T15:00:00.000Z')).toContain(
    '12:00:00 ART',
  );
  expect(parseArgentineNumber('1.500.000')).toBe(1_500_000);
  expect(parseArgentineNumber('1.500.000,50')).toBe(1_500_000.5);
  expect(parseArgentineNumber('250000')).toBe(250_000);
  expect(parseArgentineNumber('abc')).toBeNull();
});

test('autenticación Worker: contraseña, tokens HMAC, cookies seguras y origen', async () => {
  const env = {
    FINANZAS_PASSWORD: 'clave-super-secreta-2026',
    FINANZAS_SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    FINANZAS_SESSION_TTL_SECONDS: '3600',
  };

  expect(isAuthConfigured(env)).toBe(true);
  expect(
    isAuthConfigured({
      FINANZAS_PASSWORD: 'x',
      FINANZAS_SESSION_SECRET: 'short',
    }),
  ).toBe(false);

  expect(await verifyPassword('clave-super-secreta-2026', env)).toBe(true);
  expect(await verifyPassword('otra-clave', env)).toBe(false);
  expect(await verifyPassword('', env)).toBe(false);

  const now = 1_796_400_000_000;
  const { token, expiresAt, ttlSeconds } = await createSessionToken(env, now);
  expect(ttlSeconds).toBe(3600);
  expect(expiresAt).toBe(now + 3600 * 1000);

  const validCheck = await verifySessionToken(token, env, now + 60_000);
  expect(validCheck).toEqual({ valid: true, expiresAt });

  const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
  expect(await verifySessionToken(tampered, env, now + 60_000)).toEqual({
    valid: false,
  });

  const expiredCheck = await verifySessionToken(token, env, now + 3601 * 1000);
  expect(expiredCheck).toEqual({ valid: false });

  const httpsCookie = buildSessionCookie(token, true, 3600);
  expect(httpsCookie).toContain('__Host-finanzas_session=');
  expect(httpsCookie).toContain('HttpOnly');
  expect(httpsCookie).toContain('Secure');
  expect(httpsCookie).toContain('SameSite=Strict');

  const clearCookie = buildClearSessionCookie(true);
  expect(clearCookie).toContain('__Host-finanzas_session=');
  expect(clearCookie).toContain('Max-Age=0');

  expect(
    isSameOriginRequest(
      new Request('https://portfolio.matydesousa.workers.dev/api/auth/login', {
        method: 'POST',
        headers: { Origin: 'https://portfolio.matydesousa.workers.dev' },
      }),
    ),
  ).toBe(true);
  expect(
    isSameOriginRequest(
      new Request('https://portfolio.matydesousa.workers.dev/api/auth/login', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
    ),
  ).toBe(false);
});

test('rate limit: bloquea tras 5 intentos fallidos y limpia al ingresar', async () => {
  resetRateLimitStoreForTests();
  const baseNow = 1_796_400_000_000;
  const ip = '203.0.113.10';

  for (let i = 1; i <= 5; i++) {
    const before = await checkLoginRateLimit(ip, baseNow + i * 1000);
    expect(before.allowed).toBe(true);
    const after = await recordFailedLogin(ip, baseNow + i * 1000);
    expect(after.remaining).toBe(5 - i);
  }

  const sixth = await checkLoginRateLimit(ip, baseNow + 10_000);
  expect(sixth.allowed).toBe(false);
  expect(sixth.retryAfterSeconds).toBeGreaterThan(0);

  await clearLoginFailures(ip);
  const afterClear = await checkLoginRateLimit(ip, baseNow + 11_000);
  expect(afterClear.allowed).toBe(true);
});
