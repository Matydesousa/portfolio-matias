import { formatArs } from './format';
import { formatFallbackExchangeName, sanitizeExternalUrl } from './platforms';
import type {
  EntityKind,
  EntityLimits,
  EntityOperationType,
  EntityRecord,
  LimitField,
  RegulatoryRule,
  UsdtFeesMap,
} from './types';

function formatCompactArs(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  if (amount >= 1_000_000) {
    const millions = amount / 1_000_000;
    const formatted = millions.toLocaleString('es-AR', {
      maximumFractionDigits: 1,
    });
    return `~$ ${formatted} M ARS`;
  }
  return `~$ ${Math.round(amount).toLocaleString('es-AR')} ARS`;
}

function personalizedField(
  es = 'Personalizado según perfil, ingresos y nivel de verificación (ampliable con respaldo)',
  en = 'Personalized by profile, income, and KYC tier (expandable with proof)',
  shortEs?: string,
  shortEn?: string,
): LimitField {
  return {
    status: 'personalized',
    valueEs: es,
    valueEn: en,
    ...(shortEs ? { shortEs } : {}),
    ...(shortEn ? { shortEn } : {}),
    sourceKind: 'docs',
  };
}

function notPublishedField(
  es = 'No publicado de forma pública por la entidad',
  en = 'Not publicly disclosed by the entity',
  shortEs?: string,
  shortEn?: string,
): LimitField {
  return {
    status: 'not_published',
    valueEs: es,
    valueEn: en,
    ...(shortEs ? { shortEs } : {}),
    ...(shortEn ? { shortEn } : {}),
    sourceKind: 'unavailable',
  };
}

function documentedField(
  es: string,
  en: string,
  sourceKind: 'docs' | 'bcra_normative' = 'docs',
  shortEs?: string,
  shortEn?: string,
): LimitField {
  return {
    status: 'documented',
    valueEs: es,
    valueEn: en,
    ...(shortEs ? { shortEs } : {}),
    ...(shortEn ? { shortEn } : {}),
    sourceKind,
  };
}

function bcraDailyFloorShortEs(uvaValue: number | null): string {
  if (uvaValue && Number.isFinite(uvaValue)) {
    return `${formatCompactArs(15_000 * uvaValue)} · US$ 12.5k`;
  }
  return '15.000 UVAs · US$ 12.500';
}

function bcraDailyFloorShortEn(uvaValue: number | null): string {
  if (uvaValue && Number.isFinite(uvaValue)) {
    const millions = ((15_000 * uvaValue) / 1_000_000).toFixed(1);
    return `~ARS ${millions}M · US$ 12.5k`;
  }
  return '15k UVAs · US$ 12.5k';
}

function defaultLimits(
  kind: EntityKind,
  uvaValue: number | null,
): EntityLimits {
  const uvaFloorArs =
    uvaValue && Number.isFinite(uvaValue)
      ? `Piso mínimo operativo BCRA: 15.000 UVAs (~${formatArs(15_000 * uvaValue)})/día en ARS y US$ 12.500/día por cuenta; ampliable con aviso o según paquete`
      : 'Piso mínimo operativo BCRA: 15.000 UVAs/día en ARS y US$ 12.500/día por cuenta; ampliable con aviso o según paquete';
  const uvaFloorEn =
    uvaValue && Number.isFinite(uvaValue)
      ? `BCRA minimum floor: 15,000 UVAs (~${formatArs(15_000 * uvaValue)})/day in ARS and US$ 12,500/day per account; expandable on notice or by account tier`
      : 'BCRA minimum floor: 15,000 UVAs/day in ARS and US$ 12,500/day per account; expandable on notice or by account tier';
  const dailyBankShortEs = bcraDailyFloorShortEs(uvaValue);
  const dailyBankShortEn = bcraDailyFloorShortEn(uvaValue);

  if (kind === 'bank') {
    return {
      perOperation: personalizedField(
        'Personalizado según paquete y canal (Home Banking / App); ampliable con token o sucursal',
        'Personalized by account tier and channel (Web / App); expandable via token or branch',
      ),
      daily: documentedField(
        uvaFloorArs,
        uvaFloorEn,
        'bcra_normative',
        dailyBankShortEs,
        dailyBankShortEn,
      ),
      weekly: notPublishedField(
        undefined,
        undefined,
        'Sin tope semanal',
        'No weekly cap',
      ),
      monthly: personalizedField(
        'Sin tope mensual fijo del BCRA; sujeto a ingresos declarados y análisis de origen de fondos (ampliable con respaldo)',
        'No fixed BCRA monthly ceiling; based on declared income and source-of-funds review (expandable with proof)',
        'Personalizado (ampliable)',
        'Custom (expandable)',
      ),
      annual: personalizedField(
        'Según capacidad patrimonial y declaración impositiva (ampliable)',
        'Based on declared net worth and tax profile (expandable)',
      ),
      deposits: personalizedField(
        'Recepción por CBU sin tope general; efectivo/cheques según sucursal o cajero',
        'Incoming CBU without fixed cap; cash/check by branch or ATM rules',
      ),
      withdrawals: personalizedField(
        'Extracción por cajero según tarjeta/paquete (ajustable en app); caja con turno/respaldo',
        'ATM limit depends on card/tier (adjustable in app); teller per compliance',
      ),
      transfers: documentedField(
        uvaFloorArs,
        uvaFloorEn,
        'bcra_normative',
        dailyBankShortEs,
        dailyBankShortEn,
      ),
      conversions: personalizedField(
        'Compra/venta USD Oficial sujeta a normativa cambiaria BCRA y validación de ingresos',
        'Official USD FX subject to BCRA FX rules and income verification',
      ),
    };
  }

  if (kind === 'wallet') {
    return {
      perOperation: personalizedField(
        'Personalizado según nivel de cuenta y medio de pago (ampliable vía KYC)',
        'Personalized by account tier and payment rail (expandable via KYC)',
      ),
      daily: documentedField(
        `Transferencias CVU/CBU sujetas al piso BCRA de 15.000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/día o tope mayor del PSP; ampliable según nivel`,
        `CVU/CBU transfers follow BCRA 15,000 UVA floor${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/day or higher PSP cap; expandable by tier`,
        'bcra_normative',
        uvaValue
          ? `${formatCompactArs(15_000 * uvaValue)} (BCRA)`
          : '15.000 UVAs (BCRA)',
        uvaValue
          ? `~ARS ${((15_000 * uvaValue) / 1_000_000).toFixed(1)}M (BCRA)`
          : '15k UVAs (BCRA)',
      ),
      weekly: notPublishedField(),
      monthly: personalizedField(
        'Personalizado según documentación respaldatoria y perfil KYC (ampliable con comprobantes)',
        'Personalized by supporting income docs and KYC tier (expandable with proof)',
        'Personalizado (ampliable)',
        'Custom (expandable)',
      ),
      annual: notPublishedField(),
      deposits: personalizedField(
        'Personalizado según canal (CVU/CBU, efectivo en redes de cobranza o tarjeta)',
        'Personalized by rail (CVU/CBU, cash network, or card)',
      ),
      withdrawals: personalizedField(
        'Transferencia saliente CVU/CBU según límite diario configurado en la app (ampliable)',
        'Outgoing CVU/CBU per in-app daily transfer limit (expandable)',
      ),
      transfers: documentedField(
        uvaFloorArs,
        uvaFloorEn,
        'bcra_normative',
        dailyBankShortEs,
        dailyBankShortEn,
      ),
      conversions: personalizedField(
        'Sujeto a cupo y disponibilidad del proveedor de cambio/cripto integrado',
        'Subject to integrated FX/crypto partner limits and availability',
      ),
    };
  }

  if (kind === 'broker') {
    const bankFloorEs = uvaValue
      ? `Piso banco (~${formatCompactArs(15_000 * uvaValue)} / US$ 12.5k)`
      : 'Piso banco (15k UVAs / US$ 12.5k)';
    const bankFloorEn = uvaValue
      ? `Bank floor (~ARS ${((15_000 * uvaValue) / 1_000_000).toFixed(1)}M / US$ 12.5k)`
      : 'Bank floor (15k UVAs / US$ 12.5k)';

    return {
      perOperation: personalizedField(
        'Sin tope mínimo elevado; según orden de mercado y saldo disponible (ampliable según perfil)',
        'Per market order size and settled brokerage balance (expandable by profile)',
      ),
      daily: documentedField(
        `La ALyC no impone tope máximo diario de recepción; el piso inicial de envío lo define tu banco emisor (mín. BCRA 15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''} en ARS y US$ 12.500/día en USD), ampliable con aviso previo y perfil inversor`,
        `Broker sets no fixed daily receiving cap; initial funding floor follows your sending bank (BCRA min 15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''} in ARS and US$ 12,500/day in USD), expandable on notice and investor profile`,
        'docs',
        bankFloorEs,
        bankFloorEn,
      ),
      weekly: notPublishedField(),
      monthly: personalizedField(
        'Personalizado según perfil patrimonial y DDJJ de origen de fondos declarada ante la ALyC (ampliable presentando ingresos)',
        'Personalized by net-worth profile and source-of-funds declaration (expandable with income proof)',
        'Según perfil (ampliable)',
        'Per profile (expandable)',
      ),
      annual: personalizedField(
        'Personalizado según perfil tributario declarado ante la ALyC (ampliable)',
        'Personalized by declared tax profile with the broker (expandable)',
      ),
      deposits: documentedField(
        'Desde cuentas bancarias/PSP de igual titularidad (CBU/CVU), sin tope propio de la ALyC',
        'From same-owner bank or PSP accounts (CBU/CVU), no fixed broker cap',
      ),
      withdrawals: documentedField(
        'Hacia cuentas bancarias en ARS o USD de igual titularidad',
        'To same-owner ARS or USD bank accounts',
      ),
      transfers: documentedField(
        'Solo desde/hacia cuentas propias declaradas',
        'Only to/from verified same-owner accounts',
      ),
      conversions: documentedField(
        'Compra/venta de dólar oficial, MEP o CCL según normativa CNV/BCRA vigente',
        'Official, MEP, or CCL USD FX under active CNV/BCRA rules',
      ),
    };
  }

  // Exchange cripto
  return {
    perOperation: personalizedField(
      'Personalizado según libro/par y nivel de verificación KYC (ampliable)',
      'Personalized by order book/pair and KYC level (expandable)',
    ),
    daily: personalizedField(
      'Personalizado según nivel KYC inicial de la plataforma (ampliable presentando respaldo)',
      'Personalized by initial KYC tier (expandable with proof)',
      'Según KYC (ampliable)',
      'Per KYC (expandable)',
    ),
    weekly: notPublishedField(),
    monthly: personalizedField(
      'Personalizado según nivel KYC e ingresos declarados (ampliable con documentación)',
      'Personalized by KYC tier and declared income (expandable with docs)',
      'Según KYC (ampliable)',
      'Per KYC (expandable)',
    ),
    annual: notPublishedField(),
    deposits: personalizedField(
      'Depósito cripto on-chain sin tope publicado; fiat según nivel KYC',
      'On-chain crypto deposits without public cap; fiat per KYC tier',
    ),
    withdrawals: personalizedField(
      'Retiro cripto sujeto a mínimo de red y tope diario por nivel KYC (ampliable)',
      'Crypto withdrawal subject to network minimum and daily KYC cap (expandable)',
    ),
    transfers: documentedField(
      'Transferencias internas entre usuarios de la plataforma y retiros on-chain',
      'Internal platform transfers and on-chain network withdrawals',
    ),
    conversions: personalizedField(
      'Sujeto a liquidez de mercado y límites por orden',
      'Subject to market liquidity and per-order rules',
    ),
  };
}

interface CuratedEntitySeed {
  id: string;
  name: string;
  kind: EntityKind;
  officialUrl: string;
  sourceName: string;
  sourceUrl: string;
  sourceType: 'official_api' | 'official_docs' | 'aggregator_api';
  currencies: string[];
  operations: EntityOperationType[];
  commissionsEs: string;
  commissionsEn: string;
  conditionsEs: string;
  conditionsEn: string;
  verificationEs: string;
  verificationEn: string;
  hoursLabel?: string;
  is24x7?: boolean;
  comparadolarSlugs?: string[];
  criptoyaSlugs?: string[];
  customLimits?:
    | Partial<EntityLimits>
    | ((uvaValue: number | null) => Partial<EntityLimits>);
}

const CURATED_ENTITIES: CuratedEntitySeed[] = [
  {
    id: 'banco-nacion',
    name: 'Banco Nación (BNA)',
    kind: 'bank',
    officialUrl: 'https://www.bna.com.ar/Personas',
    sourceName: 'Banco de la Nación Argentina · Ayuda y Comisiones',
    sourceUrl: 'https://www.bna.com.ar/Personas/ComisionesYCargos',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Sin comisión explícita en cambio oficial BNA+ (spread incorporado en cotización); transferencias inmediatas sin cargo para personas humanas.',
    commissionsEn:
      'No separate FX fee on BNA+ official USD (spread built into quote); immediate transfers free for individuals.',
    conditionsEs:
      'Caja de ahorro en USD habilitada; operación sujeta a normativa cambiaria BCRA.',
    conditionsEn:
      'USD savings account required; subject to BCRA foreign-exchange rules.',
    verificationEs:
      'DNI argentino, validación biométrica en app BNA+ y CUIL/CUIT.',
    verificationEn:
      'Argentine ID, biometric verification in BNA+ app, and tax ID.',
    comparadolarSlugs: ['banco-nacion'],
  },
  {
    id: 'banco-provincia',
    name: 'Banco Provincia',
    kind: 'bank',
    officialUrl: 'https://www.bancoprovincia.com.ar/home/',
    sourceName: 'Banco Provincia · Tarifario y Canales Digitales',
    sourceUrl: 'https://www.bancoprovincia.com.ar/web/comisiones',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread cambiario incluido en cotización BIP; transferencias inmediatas gratuitas.',
    commissionsEn:
      'FX spread included in BIP quote; immediate transfers free for individuals.',
    conditionsEs: 'Cuenta en USD activa en Banca Internet Provincia (BIP).',
    conditionsEn: 'Active USD account in Banca Internet Provincia (BIP).',
    verificationEs: 'Identidad bancaria verificada y token de seguridad BIP.',
    verificationEn: 'Verified bank identity and BIP security token.',
    comparadolarSlugs: ['banco-provincia'],
  },
  {
    id: 'icbc',
    name: 'ICBC Argentina',
    kind: 'bank',
    officialUrl: 'https://www.icbc.com.ar/',
    sourceName: 'ICBC Argentina · Comisiones y Límites',
    sourceUrl: 'https://www.icbc.com.ar/personas/comisiones',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread incluido en cotización Access Banking; transferencias inmediatas sin cargo en cuentas personales.',
    commissionsEn:
      'Spread included in Access Banking FX quote; personal immediate transfers free.',
    conditionsEs: 'Paquete o caja de ahorro en USD y Token móvil activo.',
    conditionsEn: 'USD savings account/package and active mobile token.',
    verificationEs:
      'Alta bancaria presencial o digital con DNI y declaración de ingresos.',
    verificationEn:
      'In-branch or digital onboarding with ID and income declaration.',
    comparadolarSlugs: ['icbc'],
  },
  {
    id: 'brubank',
    name: 'Brubank',
    kind: 'bank',
    officialUrl: 'https://www.brubank.com/',
    sourceName: 'Centro de Ayuda Brubank · Límites y Dólar',
    sourceUrl: 'https://help.brubank.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread en cotización en app; transferencias CBU sin costo. Cotización preferencial para suscripción Brubank Ultra.',
    commissionsEn:
      'Spread built into in-app FX quote; CBU transfers free. Preferential spread on Brubank Ultra tier.',
    conditionsEs:
      'Operación 24/7 en app; ComparaDólar publica la cotización Ultra.',
    conditionsEn: '24/7 in-app FX; ComparaDólar tracks the Ultra tier rate.',
    verificationEs:
      'DNI argentino vigente, selfie biométrica y validación fiscal.',
    verificationEn: 'Valid Argentine ID, biometric selfie, and tax validation.',
    comparadolarSlugs: ['brubank-ultra'],
    is24x7: true,
    hoursLabel: '24/7',
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Piso mínimo BCRA: 15.000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/día en ARS y US$ 12.500/día en USD. Entre cuentas propias (mismo DNI) no rige límite de monto; en cuentas USD nuevas rige espera inicial de 48 h hábiles para transferir saliente. Ampliable vía chat de soporte en app.`,
        `BCRA minimum floor: 15,000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/day in ARS and US$ 12,500/day in USD. Same-ID own-account transfers have no amount cap; new USD accounts wait 48 business hours for outgoing wires. Expandable via in-app support.`,
        'bcra_normative',
        bcraDailyFloorShortEs(uvaValue),
        bcraDailyFloorShortEn(uvaValue),
      ),
      transfers: documentedField(
        `Mismo DNI sin límite de monto en ARS; terceros desde piso 15.000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/día y US$ 12.500/día (ampliable por soporte).`,
        `Same-ID ARS transfers uncapped; third parties from 15,000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/day and US$ 12,500/day floor (expandable via support).`,
        'bcra_normative',
      ),
    }),
  },
  {
    id: 'uala',
    name: 'Ualá (Uilo)',
    kind: 'bank',
    officialUrl: 'https://www.uala.com.ar/',
    sourceName: 'Centro de Ayuda Ualá · Dólar Oficial y MEP',
    sourceUrl: 'https://www.uala.com.ar/inversiones/comprar-vender-dolares',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'usd_mep_ccl', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread en dólar oficial 24/7; en dólar MEP rigen derechos de mercado/ALyC informados al confirmar.',
    commissionsEn:
      'Spread in 24/7 official USD; MEP USD includes market/broker fees shown at confirmation.',
    conditionsEs:
      'Caja de ahorro en USD vía Uilo (banco del grupo); MEP con cuenta comitente.',
    conditionsEn:
      'USD savings account via Uilo bank; MEP requires brokerage activation.',
    verificationEs: 'DNI argentino, biometría facial y declaración de licitud.',
    verificationEn:
      'Argentine ID, facial biometrics, and compliance declaration.',
    comparadolarSlugs: ['uala', 'uala-mep'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `CVU/CBU para mayores sin tope fijo restrictivo de sistema (piso BCRA 15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día y US$ 12.500/día en USD); cuentas de menores (13–17 años) limitadas a 3 SMVM/mes. Ampliable según validación de ingresos.`,
        `Adult CVU/CBU transfers apply BCRA floor (15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day & US$ 12,500/day USD); youth accounts (13–17) capped at 3 minimum wages/month. Expandable with income verification.`,
        'bcra_normative',
        bcraDailyFloorShortEs(uvaValue),
        bcraDailyFloorShortEn(uvaValue),
      ),
    }),
  },
  {
    id: 'cocos-bank',
    name: 'Cocos Bank (Banco Voii / Cocos)',
    kind: 'bank',
    officialUrl: 'https://cocos.capital/',
    sourceName: 'Centro de Ayuda Cocos · Cuentas y Dólar',
    sourceUrl: 'https://ayuda.cocos.capital/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'usd_mep_ccl', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Operación digital sin mantenimiento básico; spread incluido en cotización.',
    commissionsEn:
      'Digital account without basic maintenance fee; spread built into quote.',
    conditionsEs:
      'Integrado con Cocos Capital para dólar oficial y operatoria bursátil.',
    conditionsEn:
      'Integrated with Cocos Capital for official USD and brokerage operations.',
    verificationEs: 'DNI, validación biométrica y perfil de inversor.',
    verificationEn: 'ID, biometric verification, and investor profile.',
    comparadolarSlugs: ['cocos-bank', 'cocos'],
  },
  {
    id: 'banco-ciudad',
    name: 'Banco Ciudad',
    kind: 'bank',
    officialUrl: 'https://www.bancociudad.com.ar/',
    sourceName: 'Banco Ciudad · Comisiones Personas',
    sourceUrl:
      'https://www.bancociudad.com.ar/institucional/personas/Comisiones',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread cambiario en Home Banking; transferencias inmediatas sin cargo.',
    commissionsEn: 'FX spread in Home Banking; immediate transfers free.',
    conditionsEs: 'Cuenta en USD habilitada y clave Ciudad.',
    conditionsEn: 'Enabled USD account and Ciudad credentials.',
    verificationEs: 'Alta presencial o digital con DNI.',
    verificationEn: 'In-branch or digital KYC with ID.',
    comparadolarSlugs: ['banco-ciudad'],
  },
  {
    id: 'banco-hipotecario',
    name: 'Banco Hipotecario',
    kind: 'bank',
    officialUrl: 'https://www.hipotecario.com.ar/',
    sourceName: 'Banco Hipotecario · Comisiones',
    sourceUrl: 'https://www.hipotecario.com.ar/personas/comisiones/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread en cotización Búho Banking; transferencias sin cargo.',
    commissionsEn: 'FX spread in Búho Banking; transfers free.',
    conditionsEs: 'Caja de ahorro en dólares activa.',
    conditionsEn: 'Active USD savings account.',
    verificationEs: 'DNI y alta bancaria verificada.',
    verificationEn: 'ID and verified bank onboarding.',
    comparadolarSlugs: ['banco-hipotecario'],
  },
  {
    id: 'banco-supervielle',
    name: 'Banco Supervielle',
    kind: 'bank',
    officialUrl: 'https://www.supervielle.com.ar/',
    sourceName: 'Banco Supervielle · Tarifario',
    sourceUrl: 'https://www.supervielle.com.ar/personas/comisiones',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread cambiario en Online Banking; transferencias CBU gratuitas.',
    commissionsEn: 'FX spread in Online Banking; CBU transfers free.',
    conditionsEs: 'Cuenta en USD habilitada.',
    conditionsEn: 'Enabled USD account.',
    verificationEs: 'DNI y validación biométrica.',
    verificationEn: 'ID and biometric validation.',
    comparadolarSlugs: ['banco-supervielle'],
  },
  {
    id: 'banco-del-sol',
    name: 'Banco del Sol',
    kind: 'bank',
    officialUrl: 'https://www.bancodelsol.com/',
    sourceName: 'Banco del Sol · Centro de Ayuda',
    sourceUrl: 'https://ayuda.bancodelsol.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Sin costo de apertura ni transferencias; spread en cambio oficial.',
    commissionsEn: 'No opening or transfer fee; spread on official USD FX.',
    conditionsEs:
      'Banco digital regulado por BCRA; horario cambiario 10:00–15:00 ART.',
    conditionsEn: 'BCRA-regulated digital bank; FX hours 10:00–15:00 ART.',
    verificationEs: 'DNI argentino vigente y selfie biométrica.',
    verificationEn: 'Valid Argentine ID and biometric selfie.',
    comparadolarSlugs: ['banco-del-sol'],
  },
  {
    id: 'bancor',
    name: 'Bancor (Banco de Córdoba)',
    kind: 'bank',
    officialUrl: 'https://www.bancor.com.ar/',
    sourceName: 'Bancor · Comisiones y Canales',
    sourceUrl: 'https://www.bancor.com.ar/personas/comisiones/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread en BANCON; transferencias inmediatas gratuitas.',
    commissionsEn: 'FX spread in BANCON; immediate transfers free.',
    conditionsEs: 'Cuenta en USD en BANCON.',
    conditionsEn: 'Active USD account in BANCON.',
    verificationEs: 'DNI y alta bancaria.',
    verificationEn: 'ID and bank KYC.',
    comparadolarSlugs: ['bancor'],
  },
  {
    id: 'banco-bica',
    name: 'Banco Bica',
    kind: 'bank',
    officialUrl: 'https://www.bancobica.com.ar/',
    sourceName: 'Banco Bica · Información al Usuario Financiero',
    sourceUrl: 'https://www.bancobica.com.ar/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread cambiario publicado por el banco.',
    commissionsEn: 'FX spread published by the bank.',
    conditionsEs: 'Cuenta en USD habilitada.',
    conditionsEn: 'Enabled USD account.',
    verificationEs: 'Alta bancaria con DNI y documentación de ingresos.',
    verificationEn: 'Bank KYC with ID and income documentation.',
    comparadolarSlugs: ['banco-bica'],
  },
  {
    id: 'banco-columbia',
    name: 'Banco Columbia',
    kind: 'bank',
    officialUrl: 'https://www.bancocolumbia.com.ar/',
    sourceName: 'Banco Columbia · Comisiones',
    sourceUrl: 'https://www.bancocolumbia.com.ar/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread cambiario en banca online.',
    commissionsEn: 'FX spread in online banking.',
    conditionsEs: 'Cuenta en USD activa.',
    conditionsEn: 'Active USD account.',
    verificationEs: 'Alta bancaria con DNI.',
    verificationEn: 'Bank KYC with ID.',
    comparadolarSlugs: ['banco-columbia'],
  },
  {
    id: 'banco-masventas',
    name: 'Banco Masventas',
    kind: 'bank',
    officialUrl: 'https://www.bancomasventas.com.ar/',
    sourceName: 'Banco Masventas · Cotizaciones',
    sourceUrl: 'https://www.bancomasventas.com.ar/cotizaciones',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread cambiario publicado en su sitio oficial.',
    commissionsEn: 'FX spread published on its official website.',
    conditionsEs: 'Horario cambiario 10:00–16:00 ART.',
    conditionsEn: 'FX hours 10:00–16:00 ART.',
    verificationEs: 'Alta bancaria presencial/digital.',
    verificationEn: 'Bank KYC verification.',
    comparadolarSlugs: ['banco-masventas'],
  },
  {
    id: 'banco-santa-cruz',
    name: 'Banco Santa Cruz',
    kind: 'bank',
    officialUrl: 'https://www.bancosantacruz.com/',
    sourceName: 'Banco Santa Cruz · Usuario Financiero',
    sourceUrl:
      'https://www.bancosantacruz.com/atencion-al-usuario-de-servicios-financieros',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread cambiario en Home Banking.',
    commissionsEn: 'FX spread in Home Banking.',
    conditionsEs: 'Caja de ahorro en USD habilitada.',
    conditionsEn: 'Enabled USD savings account.',
    verificationEs: 'DNI y validación bancaria.',
    verificationEn: 'ID and bank KYC.',
    comparadolarSlugs: ['banco-santa-cruz'],
  },
  {
    id: 'balanz',
    name: 'Balanz',
    kind: 'broker',
    officialUrl: 'https://balanz.com/',
    sourceName: 'Balanz Capital · Tarifario y Ayuda',
    sourceUrl: 'https://ayuda.balanz.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'usd_mep_ccl', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Apertura y mantenimiento bonificados; derechos de mercado CNV/BYMA y comisión de intermediación según operación.',
    commissionsEn:
      'Free account opening/maintenance; market fees and brokerage fee per instrument.',
    conditionsEs:
      'Cuenta comitente regulada por CNV; fondeo desde cuentas propias.',
    conditionsEn:
      'CNV-regulated brokerage account; funding from same-owner bank accounts.',
    verificationEs:
      'DNI, selfie, test del inversor y declaración de origen de fondos.',
    verificationEn:
      'ID, selfie, investor profile, and source-of-funds declaration.',
    comparadolarSlugs: ['balanz'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Balanz no fija tope diario de recepción en cuenta comitente; el piso inicial de envío lo define tu banco de origen (mín. BCRA 15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día en ARS y US$ 12.500/día en USD desde cuenta propia). Este monto base se puede ampliar solicitando ampliación en tu banco y validando perfil inversor.`,
        `Balanz sets no daily receiving cap on brokerage accounts; initial funding floor comes from your sending bank (BCRA min 15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day in ARS and US$ 12,500/day USD from own account). Expandable with bank notice & investor profile.`,
        'docs',
        uvaValue
          ? `Piso banco (~${formatCompactArs(15_000 * uvaValue)})`
          : 'Piso banco (15k UVAs)',
        uvaValue
          ? `Bank floor (~ARS ${((15_000 * uvaValue) / 1_000_000).toFixed(1)}M)`
          : 'Bank floor (15k UVAs)',
      ),
      monthly: personalizedField(
        'Sin tope mensual publicado por Balanz; sujeto a perfil patrimonial y DDJJ de origen de fondos (ampliable presentando respaldo de ingresos).',
        'No fixed monthly cap published by Balanz; governed by investor profile and source-of-funds compliance (expandable with proof).',
        'Según perfil (ampliable)',
        'Per profile (expandable)',
      ),
    }),
  },
  {
    id: 'plus',
    name: 'Plus Cambio / Plus Inversiones',
    kind: 'broker',
    officialUrl: 'https://plus.com.ar/',
    sourceName: 'Plus · Centro de Ayuda',
    sourceUrl: 'https://plus.com.ar/home',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT'],
    operations: [
      'usd_oficial',
      'usd_mep_ccl',
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ],
    commissionsEs: 'Spread incluido en cotización oficial, MEP y cripto.',
    commissionsEn: 'Spread included in official, MEP, and crypto quotes.',
    conditionsEs: 'Transferencias desde cuentas bancarias propias.',
    conditionsEn: 'Transfers from verified same-owner bank accounts.',
    verificationEs: 'DNI y verificación KYC digital.',
    verificationEn: 'ID and digital KYC verification.',
    comparadolarSlugs: ['plus', 'plus-crypto', 'plus-inversiones'],
  },
  {
    id: 'reba',
    name: 'Reba (Compañía Financiera)',
    kind: 'wallet',
    officialUrl: 'https://www.reba.com.ar/',
    sourceName: 'Reba · Centro de Ayuda',
    sourceUrl: 'https://www.reba.com.ar/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread en dólar oficial; transferencias CBU/CVU gratuitas en cuentas personales.',
    commissionsEn: 'Spread on official USD; personal CBU/CVU transfers free.',
    conditionsEs:
      'Entidad financiera regulada por BCRA con caja de ahorro en USD.',
    conditionsEn:
      'BCRA-regulated financial entity offering USD savings accounts.',
    verificationEs: 'DNI argentino y selfie biométrica.',
    verificationEn: 'Argentine ID and biometric selfie.',
    comparadolarSlugs: ['reba'],
  },
  {
    id: 'tiendadolar',
    name: 'Tienda Dólar',
    kind: 'broker',
    officialUrl: 'https://tiendadolar.com.ar/',
    sourceName: 'Tienda Dólar · Preguntas Frecuentes',
    sourceUrl: 'https://tiendadolar.com.ar/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_oficial', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spread cambiario incluido en cotización publicada.',
    commissionsEn: 'FX spread included in published quote.',
    conditionsEs: 'Cuentas bancarias en ARS y USD a nombre del mismo titular.',
    conditionsEn: 'Same-owner ARS and USD bank accounts required.',
    verificationEs: 'DNI, validación biométrica y origen de fondos.',
    verificationEn: 'ID, biometric KYC, and source-of-funds verification.',
    comparadolarSlugs: ['tiendadolar'],
  },
  {
    id: 'fiwind',
    name: 'Fiwind',
    kind: 'exchange',
    officialUrl: 'https://www.fiwind.io/',
    sourceName: 'Centro de Ayuda Fiwind · Límites y Comisiones',
    sourceUrl: 'https://ayuda.fiwind.io/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: [
      'usd_mep_ccl',
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ],
    commissionsEs:
      'Spread en conversión cripto (reflejado en totalAsk/totalBid); retiros on-chain según red (consultados en CriptoYa /api/fees).',
    commissionsEn:
      'Spread in crypto conversions (reflected in totalAsk/totalBid); on-chain fees per network (queried from CriptoYa /api/fees).',
    conditionsEs:
      'Admite depósito local en ARS y USD por CBU propio, además de MEP y cripto.',
    conditionsEn:
      'Supports local ARS & USD bank deposits, MEP USD, and crypto.',
    verificationEs:
      'DNI/pasaporte, biometría y documentación de ingresos para ampliar cupo.',
    verificationEn: 'ID/passport, biometrics, and income docs to raise limits.',
    comparadolarSlugs: ['fiwind-cripto', 'fiwind-mep'],
    criptoyaSlugs: ['fiwind'],
    customLimits: {
      daily: documentedField(
        'Opera dentro del cupo mensual inicial de US$ 4.500 (Nivel Inversor Gold; sin sub-tope diario restrictivo). Conversiones cripto-a-cripto y envíos internos sin tope. Ampliable subiendo a Platinum (domicilio) o Black (comprobantes de ingresos).',
        'Uses your US$ 4,500 initial monthly allowance (Gold tier; no tight daily sub-cap). Crypto-to-crypto and internal transfers uncapped. Expandable to Platinum (address) or Black (income proof).',
        'docs',
        'Cupo mes (US$ 4.500)',
        'Month pool (US$ 4.5k)',
      ),
      monthly: documentedField(
        'Base inicial (Nivel Gold): US$ 4.500/mes equivalentes en compra/venta cripto con ARS o USD (ampliable a Nivel Platinum con domicilio y Black con recibos/monotributo/DDJJ).',
        'Initial baseline (Gold tier): US$ 4,500/month equiv. in fiat-to-crypto swaps (expandable to Platinum with proof of address and Black with income docs).',
        'docs',
        'US$ 4.500 (base)',
        'US$ 4,500 (base)',
      ),
      annual: documentedField(
        'Base inicial (Nivel Gold): US$ 12.500/año equivalentes en operatoria fiat; ampliable según documentación en app > Límites.',
        'Initial baseline (Gold tier): US$ 12,500/year equiv. in fiat trading; expandable via in-app Limits verification.',
      ),
    },
  },
  {
    id: 'lemoncash',
    name: 'Lemon Cash',
    kind: 'wallet',
    officialUrl: 'https://www.lemon.me/',
    sourceName: 'Lemon Help Center · Límites y Comisiones',
    sourceUrl: 'https://help.lemon.me/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Comisión de compra/venta cripto incluida en totalAsk/totalBid (~0,5%–1%); retiro on-chain según red.',
    commissionsEn:
      'Crypto swap fee included in totalAsk/totalBid (~0.5%–1%); on-chain withdrawal per network.',
    conditionsEs:
      'Cuenta CVU local, transferencias internas por $lemontag sin costo y mercado P2P.',
    conditionsEn:
      'Local CVU account, free internal $lemontag transfers, and P2P rail.',
    verificationEs:
      'DNI argentino, biometría y justificación de fondos según volumen.',
    verificationEn:
      'Argentine ID, biometrics, and volume-based compliance docs.',
    comparadolarSlugs: ['lemoncash'],
    criptoyaSlugs: ['lemoncash', 'lemoncashp2p'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Transferencias CVU sujetas al piso BCRA de 15.000 UVAs${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/día; envíos por $lemontag entre usuarios sin tope. Montos ampliables según validación KYC.`,
        `CVU transfers follow BCRA 15,000 UVA floor${uvaValue ? ` (~${formatArs(15_000 * uvaValue)})` : ''}/day; $lemontag user transfers uncapped. Expandable via KYC.`,
        'bcra_normative',
        uvaValue
          ? `${formatCompactArs(15_000 * uvaValue)} (BCRA)`
          : '15.000 UVAs (BCRA)',
        uvaValue
          ? `~ARS ${((15_000 * uvaValue) / 1_000_000).toFixed(1)}M (BCRA)`
          : '15k UVAs (BCRA)',
      ),
      monthly: documentedField(
        'Hasta 100 transferencias bancarias CVU gratuitas por mes calendario (luego retiro único total o ampliación con Pack Business). Cupo en monto ampliable con documentación de ingresos.',
        'Up to 100 free CVU bank transfers per calendar month ($lemontag uncapped). Amount cap expandable via KYC / income proof.',
        'docs',
        '100 transf. CVU/mes',
        '100 CVU tx/month',
      ),
    }),
  },
  {
    id: 'belo',
    name: 'Belo',
    kind: 'wallet',
    officialUrl: 'https://www.belo.app/',
    sourceName: 'Belo Ayuda · Límites y Tarifas',
    sourceUrl: 'https://help.belo.app/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread incluido en cotización (totalAsk/totalBid); retiros on-chain según tarifa de red en CriptoYa.',
    commissionsEn:
      'Spread included in quote (totalAsk/totalBid); on-chain withdrawal per network fee.',
    conditionsEs: 'CVU en ARS, cuenta receptora USD y conversión cripto 24/7.',
    conditionsEn: 'ARS CVU, USD receiving account, and 24/7 crypto swaps.',
    verificationEs: 'DNI/pasaporte, selfie biométrica y validación de perfil.',
    verificationEn: 'ID/passport, biometric selfie, and profile verification.',
    comparadolarSlugs: ['belo'],
    criptoyaSlugs: ['belo'],
    customLimits: {
      daily: documentedField(
        'Base estándar: hasta US$ 5.000/día equivalentes en retiros, intercambios fiat/cripto y depósitos USD por CBU (depósito ARS desde $ 1 sin tope fijo inicial). Ampliable desde Perfil > Límites de cuenta.',
        'Standard baseline: up to US$ 5,000/day equiv. for fiat/crypto swaps, withdrawals, and local CBU USD deposits. Expandable via Profile > Account limits.',
        'docs',
        'US$ 5.000 (base)',
        'US$ 5,000 (base)',
      ),
      monthly: documentedField(
        'Base estándar: hasta US$ 100.000/mes en retiros a pesos/cripto (cuenta receptora USD terceros: base US$ 14.000/mes y US$ 4.000/op). Ampliable adjuntando comprobantes.',
        'Standard baseline: up to US$ 100,000/month equiv. for local withdrawals (USD third-party receiving: US$ 14,000/mo, US$ 4,000/tx). Expandable with income docs.',
        'docs',
        'US$ 100.000 (base)',
        'US$ 100,000 (base)',
      ),
      annual: documentedField(
        'Base anual estándar: US$ 100.000 equivalentes (ampliable con documentación de origen de fondos; tarjeta Mastercard US$ 5.000/mes y US$ 50.000/año).',
        'Standard annual limit: US$ 100,000 equiv. (expandable with source-of-funds proof; card limit US$ 5,000/mo & US$ 50,000/yr).',
      ),
    },
  },
  {
    id: 'ripio',
    name: 'Ripio / Ripio Trade',
    kind: 'exchange',
    officialUrl: 'https://www.ripio.com/ar/',
    sourceName: 'API Pública Ripio Trade (/v4/public/pairs) y Ayuda Ripio',
    sourceUrl: 'https://trade.ripio.com/',
    sourceType: 'official_api',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Ripio Trade aplica comisión maker/taker (~0,5% incluida en totalAsk/totalBid); retiros cripto por red.',
    commissionsEn:
      'Ripio Trade charges maker/taker fee (~0.5% included in totalAsk/totalBid); network crypto fees.',
    conditionsEs:
      'PSAV registrado ante CNV; saldo unificado en ecosistema Ripio.',
    conditionsEn: 'CNV-registered VASP; shared Ripio ecosystem balances.',
    verificationEs:
      'KYC completo (DNI + selfie) y declaración impositiva para topes ampliados.',
    verificationEn: 'Full KYC (ID + selfie) and tax docs for higher limits.',
    comparadolarSlugs: ['ripio'],
    criptoyaSlugs: ['ripio', 'ripioexchange'],
    customLimits: {
      daily: documentedField(
        'Hasta 50 retiros diarios por CBU/CVU y depósitos CBU/CVU desde $ 1 ARS (tarjeta hasta $ 500.000/op); el tope de monto diario se consulta y amplía en Perfil > Límites con documentación.',
        'Up to 50 daily CBU/CVU withdrawals and bank deposits from ARS 1 (card up to ARS 500,000/tx); amount cap shown and expandable in Profile > Limits.',
        'docs',
        '50 retiros/día · KYC',
        '50 tx/day · KYC',
      ),
      monthly: personalizedField(
        'Personalizado en Perfil > Límites según validación KYC y respaldo de ingresos (envíos Ripio Tag: 10/día y 30/mes; ampliable vía Soporte).',
        'Personalized in Profile > Limits per KYC tier and income proof (Ripio Tag: 10/day & 30/month; expandable via Support).',
        'Según perfil (ampliable)',
        'Per profile (expandable)',
      ),
      annual: documentedField(
        'Depósitos con tarjeta hasta $ 15.000.000 ARS/año; depósitos CBU/CVU y operatoria ampliables según nivel KYC.',
        'Card deposits capped at ARS 15,000,000/year; bank CBU/CVU limits expandable per KYC tier.',
      ),
    },
  },
  {
    id: 'letsbit',
    name: "Let'sBit (LB Finanzas)",
    kind: 'exchange',
    officialUrl: 'https://letsbit.io/',
    sourceName: "Let'sBit / LB Finanzas · Ayuda y Tarifas",
    sourceUrl: 'https://letsbit.io/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Cotizaciones finales reflejadas en totalAsk/totalBid; retiro USDT según red.',
    commissionsEn:
      'Final quotes reflected in totalAsk/totalBid; USDT withdrawals per network.',
    conditionsEs: 'CVU/CBU local en ARS y USD, disponible 24/7.',
    conditionsEn: 'Local ARS/USD CVU/CBU rails, available 24/7.',
    verificationEs:
      'DNI argentino, biometría y validación de ingresos según monto.',
    verificationEn:
      'Argentine ID, biometrics, and income checks for higher tiers.',
    comparadolarSlugs: ['letsbit'],
    criptoyaSlugs: ['letsbit'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Riel CVU/CBU alineado al piso BCRA (15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día); el tope inicial de cuenta nueva depende del KYC básico y se amplía presentando comprobantes de ingresos.`,
        `CVU/CBU rail aligned with BCRA floor (15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day); initial cap depends on KYC and expands with income docs.`,
        'docs',
        'Piso CVU · base KYC',
        'CVU floor · KYC base',
      ),
      monthly: personalizedField(
        'Tope mensual inicial acotado tras registro básico; ampliable en la app adjuntando recibo de sueldo, monotributo o DDJJ.',
        'Initial monthly cap upon basic signup; expandable by submitting income or tax documentation.',
        'Base KYC (ampliable)',
        'KYC base (expandable)',
      ),
    }),
  },
  {
    id: 'satoshitango',
    name: 'SatoshiTango',
    kind: 'exchange',
    officialUrl: 'https://www.satoshitango.com/',
    sourceName: 'SatoshiTango · Tarifas y Límites',
    sourceUrl: 'https://www.satoshitango.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Comisión operativa (~0,5%–1%) reflejada en totalAsk/totalBid; retiro on-chain por red.',
    commissionsEn:
      'Trading fee (~0.5%–1%) reflected in totalAsk/totalBid; network withdrawal fee.',
    conditionsEs: 'Soporta fondeo y retiro en ARS y USD locales.',
    conditionsEn: 'Supports local ARS and USD funding/withdrawals.',
    verificationEs: 'DNI, selfie y declaración de licitud de fondos.',
    verificationEn: 'ID, selfie, and source-of-funds compliance.',
    comparadolarSlugs: ['satoshitango'],
    criptoyaSlugs: ['satoshitango'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Transferencias locales bajo piso BCRA (15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día); cupo fiat inicial asignado por nivel KYC y ampliable desde el panel de cuenta.`,
        `Local rails under BCRA floor (15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day); initial fiat cap scales with KYC in account settings.`,
        'docs',
        'Base KYC (ampliable)',
        'KYC base (expandable)',
      ),
      monthly: personalizedField(
        'Cupo mensual personalizado según nivel KYC y validación de ingresos (ampliable desde el panel).',
        'Monthly limit personalized by KYC tier and income verification (expandable in dashboard).',
        'Base KYC (ampliable)',
        'KYC base (expandable)',
      ),
    }),
  },
  {
    id: 'decrypto',
    name: 'Decrypto',
    kind: 'exchange',
    officialUrl: 'https://www.decrypto.la/',
    sourceName: 'Decrypto · Centro de Ayuda y Comisiones',
    sourceUrl: 'https://www.decrypto.la/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'BTC'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Comisión de mercado reflejada en totalAsk/totalBid; retiro cripto según red.',
    commissionsEn:
      'Market fee reflected in totalAsk/totalBid; crypto withdrawal per network.',
    conditionsEs: 'Cuentas bancarias propias en ARS y USD.',
    conditionsEn: 'Same-owner ARS and USD bank accounts required.',
    verificationEs:
      'KYC con DNI y comprobantes de ingresos para límites ampliados.',
    verificationEn: 'ID KYC and income proofs for higher tiers.',
    comparadolarSlugs: ['decrypto'],
    criptoyaSlugs: ['decrypto'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Depósitos y retiros desde cuentas bancarias propias (piso banco 15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día en ARS y US$ 12.500/día en USD); tope operativo ampliable según ingresos declarados.`,
        `Same-owner bank rails (bank floor 15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day ARS & US$ 12,500/day USD); expandable with income verification.`,
        'docs',
        'Base KYC (ampliable)',
        'KYC base (expandable)',
      ),
      monthly: personalizedField(
        'Asignado según perfil KYC y origen de fondos; ampliable enviando recibos/facturación/DDJJ.',
        'Assigned per KYC profile and source-of-funds compliance; expandable with income docs.',
        'Base KYC (ampliable)',
        'KYC base (expandable)',
      ),
    }),
  },
  {
    id: 'tiendacrypto',
    name: 'TiendaCrypto',
    kind: 'exchange',
    officialUrl: 'https://tiendacrypto.com/',
    sourceName: 'TiendaCrypto · Preguntas Frecuentes',
    sourceUrl: 'https://tiendacrypto.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread y comisión incluidos en totalAsk/totalBid; retiro por red.',
    commissionsEn:
      'Spread and fee included in totalAsk/totalBid; network fees apply.',
    conditionsEs: 'Fondeo y retiro local ARS/USD 24/7.',
    conditionsEn: 'Local ARS/USD funding and withdrawal 24/7.',
    verificationEs: 'DNI/pasaporte y validación biométrica.',
    verificationEn: 'ID/passport and biometric KYC.',
    comparadolarSlugs: ['tiendacrypto'],
    criptoyaSlugs: ['tiendacrypto'],
    customLimits: {
      daily: personalizedField(
        'Se asigna un cupo base automático al validar el CUIT (visible en Perfil > Límites); ampliable con recibos de sueldo, monotributo o DDJJ.',
        'Automatic baseline assigned upon CUIT validation (visible in Profile > Limits); expandable with income docs.',
        'Cupo CUIT (ampliable)',
        'CUIT base (expandable)',
      ),
      monthly: personalizedField(
        'Límite base calculado según perfil socioeconómico y CUIT; ampliable presentando respaldo de ingresos en la app.',
        'Monthly base calculated from CUIT/KYC profile; expandable with income proof.',
        'Base CUIT (ampliable)',
        'CUIT base (expandable)',
      ),
    },
  },
  {
    id: 'cocoscrypto',
    name: 'Cocos Crypto',
    kind: 'exchange',
    officialUrl: 'https://cocos.capital/',
    sourceName: 'Cocos Crypto · Ayuda',
    sourceUrl: 'https://ayuda.cocos.capital/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spread incluido en cotización; retiro USDT vía Polygon listado en CriptoYa.',
    commissionsEn:
      'Spread included in quote; USDT withdrawal via Polygon listed on CriptoYa.',
    conditionsEs: 'Integrado con Cocos Capital y Cocos Bank.',
    conditionsEn: 'Integrated with Cocos Capital and Cocos Bank.',
    verificationEs: 'KYC completo y perfil de inversor.',
    verificationEn: 'Full KYC and investor profile.',
    comparadolarSlugs: ['cocoscrypto'],
    criptoyaSlugs: ['cocoscrypto'],
    customLimits: (uvaValue) => ({
      daily: documentedField(
        `Integrado con cuentas propias (piso banco/BCRA 15.000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/día ARS); ampliable según perfil inversor en Cocos Capital.`,
        `Integrated with own bank rails (BCRA floor 15,000 UVAs${uvaValue ? ` / ~${formatArs(15_000 * uvaValue)}` : ''}/day); expandable with investor profile.`,
        'docs',
        'Piso banco · perfil',
        'Bank floor · profile',
      ),
      monthly: personalizedField(
        'Personalizado según perfil inversor y documentación declarada en Cocos (ampliable con respaldo).',
        'Personalized per investor profile and income declaration at Cocos (expandable).',
        'Según perfil (ampliable)',
        'Per profile (expandable)',
      ),
    }),
  },
  {
    id: 'binance',
    name: 'Binance / Binance P2P',
    kind: 'exchange',
    officialUrl: 'https://www.binance.com/',
    sourceName: 'Binance Public API (/api/v3/exchangeInfo) & Support',
    sourceUrl: 'https://www.binance.com/en/fee/trading',
    sourceType: 'official_api',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spot ~0,1% maker/taker (reflejado en totalAsk/totalBid); P2P 0% taker; retiros on-chain según red en CriptoYa.',
    commissionsEn:
      'Spot ~0.1% maker/taker (in totalAsk/totalBid); P2P 0% taker; on-chain withdrawal fees from CriptoYa.',
    conditionsEs:
      'Spot USDT/ARS directo y mercado P2P con saldo unificado; sin depósito directo por CBU USD local.',
    conditionsEn:
      'Direct USDT/ARS spot & P2P with unified wallet; no direct Argentine CBU USD deposit.',
    verificationEs:
      'KYC obligatorio (documento + selfie + prueba de domicilio según nivel).',
    verificationEn: 'Mandatory KYC (ID + selfie + proof of address per tier).',
    comparadolarSlugs: ['binance'],
    criptoyaSlugs: ['binance', 'binancep2p'],
    customLimits: {
      daily: documentedField(
        'Retiro cripto base KYC verificado (Nivel 1 / Regular): hasta 50 BTC equivalentes cada 24 h; ampliable con nivel Verified Plus y VIP.',
        'Base KYC-verified (Level 1 / Regular) crypto withdrawal: up to 50 BTC equivalent per 24h; expandable with Verified Plus & VIP tiers.',
        'docs',
        '50 BTC/día (KYC)',
        '50 BTC/day (KYC)',
      ),
      monthly: documentedField(
        'Sin tope mensual fijo publicado en spot/retiro cripto (opera por cupo diario de 50 BTC; P2P y canales fiat locales según KYC).',
        'No fixed monthly cap published for spot/crypto withdrawals (governed by 50 BTC daily cap; P2P/local fiat per KYC).',
        'docs',
        'Sin tope fijo (KYC)',
        'No fixed cap (KYC)',
      ),
    },
  },
  {
    id: 'okx',
    name: 'OKX / OKX P2P',
    kind: 'exchange',
    officialUrl: 'https://www.okx.com/',
    sourceName: 'OKX Public API (/api/v5/public/instruments) & Fee Schedule',
    sourceUrl: 'https://www.okx.com/fees',
    sourceType: 'official_api',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spot maker 0,08% / taker 0,10%; P2P sin comisión al tomador; retiro on-chain por red.',
    commissionsEn:
      'Spot maker 0.08% / taker 0.10%; P2P zero taker fee; network withdrawal fees.',
    conditionsEs: 'Mercado P2P disponible para usuarios verificados.',
    conditionsEn: 'P2P marketplace available for KYC-verified users.',
    verificationEs: 'KYC nivel 1/2 con documento y verificación facial.',
    verificationEn: 'Level 1/2 KYC with government ID and facial verification.',
    criptoyaSlugs: ['okexp2p'],
    customLimits: {
      daily: documentedField(
        'Retiro base KYC Nivel 1 (VIP 0): hasta 10.000.000 USDT equivalentes cada 24 h (ampliable según nivel VIP).',
        'Base KYC Level 1 (VIP 0) withdrawal: up to 10,000,000 USDT equiv. per 24h (expandable by VIP tier).',
        'docs',
        '10.000.000 USDT',
        '10,000,000 USDT',
      ),
      monthly: documentedField(
        'Sin tope mensual fijo publicado tras completar KYC básico (sujeto a cupo diario de 24 h y reglas P2P).',
        'No fixed monthly cap published after KYC verification (subject to 24h withdrawal limit & P2P rules).',
        'docs',
        'Sin tope fijo',
        'No fixed cap',
      ),
    },
  },
  {
    id: 'bybit',
    name: 'Bybit / Bybit P2P',
    kind: 'exchange',
    officialUrl: 'https://www.bybit.com/',
    sourceName: 'Bybit Help Center · P2P & Fees',
    sourceUrl: 'https://www.bybit.com/en/help-center/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spot ~0,1% maker/taker; P2P 0% taker; retiros on-chain por red.',
    commissionsEn:
      'Spot ~0.1% maker/taker; P2P 0% taker; on-chain withdrawal fees per network.',
    conditionsEs: 'Mercado P2P en ARS/USD y spot internacional.',
    conditionsEn: 'ARS/USD P2P marketplace and international spot books.',
    verificationEs: 'KYC nivel 1 obligatorio para operar P2P y retiros.',
    verificationEn: 'Level 1 KYC required for P2P and withdrawals.',
    criptoyaSlugs: ['bybit', 'bybitp2p'],
    customLimits: {
      daily: documentedField(
        'Retiro cripto base KYC Estándar Nivel 1 (No-VIP): hasta 1.000.000 USDT/día; ampliable por nivel VIP y Verificación Avanzada.',
        'Base Standard KYC Level 1 (Non-VIP) crypto withdrawal: up to 1,000,000 USDT/day; expandable via VIP & Pro KYC.',
        'docs',
        '1.000.000 USDT',
        '1,000,000 USDT',
      ),
      monthly: documentedField(
        'Sin límite mensual fijo en retiros cripto a partir de KYC Nivel 1 estándar (opera por cupo diario de 1M USDT).',
        'No fixed monthly cap on crypto withdrawals from Standard KYC Level 1 (daily 1M USDT cap applies).',
        'docs',
        'Sin tope fijo',
        'No fixed cap',
      ),
    },
  },
  {
    id: 'bitget',
    name: 'Bitget / Bitget P2P',
    kind: 'exchange',
    officialUrl: 'https://www.bitget.com/',
    sourceName: 'Bitget Support · Fees & P2P',
    sourceUrl: 'https://www.bitget.com/fee',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Spot 0,1% estándar; P2P sin cargo para tomador; retiros por red.',
    commissionsEn:
      'Standard 0.1% spot fee; zero P2P taker fee; network fees on withdrawal.',
    conditionsEs: 'Acceso P2P sujeto a verificación de identidad.',
    conditionsEn: 'P2P access requires identity verification.',
    verificationEs: 'KYC nivel 1 con DNI/pasaporte y biometría.',
    verificationEn: 'Level 1 KYC with ID/passport and biometrics.',
    criptoyaSlugs: ['bitget', 'bitgetp2p'],
    customLimits: {
      daily: documentedField(
        'Retiro cripto base KYC Nivel 1 (VIP 0): hasta 3.000.000 USDT cada 24 h; ampliable con niveles VIP.',
        'Base KYC Level 1 (VIP 0) crypto withdrawal: up to 3,000,000 USDT per 24h; expandable via VIP tiers.',
        'docs',
        '3.000.000 USDT',
        '3,000,000 USDT',
      ),
      monthly: documentedField(
        'Sin tope mensual fijo publicado para cuentas verificadas con KYC Nivel 1.',
        'No fixed monthly cap published for Level 1 KYC-verified accounts.',
        'docs',
        'Sin tope fijo',
        'No fixed cap',
      ),
    },
  },
  {
    id: 'kucoin',
    name: 'KuCoin / KuCoin P2P',
    kind: 'exchange',
    officialUrl: 'https://www.kucoin.com/',
    sourceName: 'KuCoin Support · Fees & Limits',
    sourceUrl: 'https://www.kucoin.com/vip/level',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'BTC', 'ETH'],
    operations: ['crypto_trade', 'p2p', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Spot 0,1% base; retiros on-chain según tarifa de red.',
    commissionsEn: 'Base 0.1% spot fee; on-chain withdrawal per network fee.',
    conditionsEs: 'P2P y spot internacional.',
    conditionsEn: 'International spot and P2P marketplace.',
    verificationEs: 'KYC obligatorio para fiat/P2P y límites estándar.',
    verificationEn: 'Mandatory KYC for fiat/P2P and standard limits.',
    criptoyaSlugs: ['kucoin', 'kucoinp2p'],
    customLimits: {
      daily: documentedField(
        'Retiro cripto base con verificación individual (KYC): hasta 999.999 USDT cada 24 h; ampliable por nivel VIP.',
        'Base KYC-verified individual crypto withdrawal: up to 999,999 USDT per 24h; expandable via VIP levels.',
        'docs',
        '999.999 USDT',
        '999,999 USDT',
      ),
      monthly: documentedField(
        'Sin tope mensual fijo publicado tras KYC individual (sujeto al tope móvil de 24 h).',
        'No fixed monthly cap published after individual KYC (24h rolling cap applies).',
        'docs',
        'Sin tope fijo',
        'No fixed cap',
      ),
    },
  },
  {
    id: 'bitso',
    name: 'Bitso / Bitso Alpha',
    kind: 'exchange',
    officialUrl: 'https://bitso.com/',
    sourceName: 'Bitso Public API (/v3/available_books/) & Help Center',
    sourceUrl: 'https://bitso.com/fees',
    sourceType: 'official_api',
    currencies: ['ARS', 'USD', 'USDT', 'BTC'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Bitso Alpha maker/taker escalonado (~0,5%–0,65%); retiros ARS por CVU/CBU.',
    commissionsEn:
      'Bitso Alpha tiered maker/taker (~0.5%–0.65%); ARS withdrawals via CVU/CBU.',
    conditionsEs: 'Libro de órdenes USDT/ARS activo en Bitso Alpha.',
    conditionsEn: 'Active USDT/ARS order book on Bitso Alpha.',
    verificationEs: 'DNI argentino, biometría y límites escalonados por nivel.',
    verificationEn: 'Argentine ID, biometrics, and tiered verification limits.',
    criptoyaSlugs: ['bitso', 'bitsoalpha'],
    customLimits: {
      daily: documentedField(
        'Depósitos CVU suelen acreditar de inmediato y se imputan dentro del cupo mensual escalonado por nivel KYC (Nivel 1 → Nivel 2 ampliable en ~72 h hábiles).',
        'CVU deposits usually settle immediately within your tiered monthly KYC pool (Level 1 → Level 2 upgrade in ~72 business hours).',
        'docs',
        'Escalonado KYC (N1→N2)',
        'Tiered KYC (L1→L2)',
      ),
      monthly: documentedField(
        'Topes mensuales renovables el día 1 de cada mes según nivel (Cuenta > Límites de transacción); ampliable a Nivel 2 enviando domicilio e ingresos en bitso.com/upgrade-onboarding.',
        'Monthly limits reset on the 1st by tier (Account > Transaction limits); expandable to Level 2 with address and income proof.',
        'docs',
        'Escalonado KYC (N1→N2)',
        'Tiered KYC (L1→L2)',
      ),
    },
  },
  {
    id: 'nexo',
    name: 'Nexo',
    kind: 'exchange',
    officialUrl: 'https://nexo.com/',
    sourceName: 'Nexo Help Center · Transfers & Limits',
    sourceUrl: 'https://support.nexo.com/',
    sourceType: 'official_docs',
    currencies: ['USD', 'USDT', 'USDC', 'BTC', 'ETH'],
    operations: [
      'usd_mep_ccl',
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ],
    commissionsEs:
      'Spread en exchange integrado; retiros cripto gratuitos según nivel de lealtad o tarifa de red.',
    commissionsEn:
      'Integrated swap spread; free crypto withdrawals by loyalty tier or network fee.',
    conditionsEs: 'Plataforma internacional sin riel directo CVU/CBU ARS.',
    conditionsEn:
      'International platform without direct Argentine ARS CVU/CBU rails.',
    verificationEs:
      'Verificación KYC internacional (pasaporte/DNI + domicilio).',
    verificationEn: 'International KYC (passport/ID + proof of address).',
    comparadolarSlugs: ['nexo'],
    criptoyaSlugs: ['nexo'],
    customLimits: {
      daily: documentedField(
        'Base estándar (24 h móviles): hasta US$ 500.000/día en retiros cripto y US$ 100.000/día en retiros bancarios fiat (préstamos stablecoins hasta US$ 2.000.000/día); ampliable vía soporte.',
        'Standard 24h rolling baseline: up to US$ 500,000/day crypto withdrawals & US$ 100,000/day fiat bank withdrawals; expandable via support.',
        'docs',
        'US$ 500k cripto / 100k fiat',
        'US$ 500k crypto / 100k fiat',
      ),
      monthly: documentedField(
        'Sin tope mensual fijo publicado mientras se respete el límite móvil de 24 h y controles de cumplimiento.',
        'No fixed monthly withdrawal cap published within 24h rolling limits and compliance checks.',
        'docs',
        'Sin tope fijo',
        'No fixed cap',
      ),
    },
  },
  {
    id: 'astropay',
    name: 'AstroPay',
    kind: 'wallet',
    officialUrl: 'https://www.astropay.com/',
    sourceName: 'AstroPay Support · Fees & Limits',
    sourceUrl: 'https://www.astropay.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT'],
    operations: [
      'usd_mep_ccl',
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ],
    commissionsEs:
      'Spread incluido en cotización (CCL / cripto); retiro ARS local según medios habilitados.',
    commissionsEn:
      'Spread included in quote (CCL / crypto); local ARS withdrawal per enabled rails.',
    conditionsEs: 'Billetera global con operatoria ARS, USD CCL y cripto.',
    conditionsEn: 'Global wallet supporting ARS, CCL USD, and crypto.',
    verificationEs: 'Verificación de identidad y teléfono + límites por nivel.',
    verificationEn: 'Identity and phone verification with tiered limits.',
    comparadolarSlugs: ['astropay'],
    criptoyaSlugs: ['astropay'],
    customLimits: {
      daily: personalizedField(
        'Tope diario escalonado según nivel KYC y pasarela local; ampliable completando verificación VIP y origen de fondos.',
        'Tiered daily cap per KYC and local payment rail; expandable via VIP verification and source-of-funds.',
        'Según KYC (ampliable)',
        'Per KYC (expandable)',
      ),
      monthly: documentedField(
        'Referencia estándar local en torno a ~$ 20.000.000 ARS/mes para cuentas verificadas estándar (sujeto a condiciones vigentes; ampliable a niveles VIP con respaldo).',
        'Local standard reference around ~ARS 20,000,000/month for verified accounts (subject to current terms; expandable to VIP tiers).',
        'docs',
        '~$ 20 M ARS (ref.)',
        '~ARS 20M (ref.)',
      ),
    },
  },
  {
    id: 'takenos',
    name: 'Takenos',
    kind: 'wallet',
    officialUrl: 'https://www.takenos.com/',
    sourceName: 'Takenos Help Center · Comisiones y Límites',
    sourceUrl: 'https://www.takenos.com/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT', 'USDC'],
    operations: ['crypto_trade', 'deposit_withdraw', 'transfers'],
    commissionsEs: 'Comisión por retiro/conversión reflejada en cotización.',
    commissionsEn: 'Withdrawal/conversion fee reflected in published quote.',
    conditionsEs:
      'Orientada a cobros internacionales en USD/USDC/USDT y retiro local en ARS.',
    conditionsEn:
      'Focused on international USD/stablecoin payouts and local ARS withdrawals.',
    verificationEs: 'DNI/pasaporte, biometría y validación de actividad.',
    verificationEn: 'ID/passport, biometrics, and activity verification.',
    comparadolarSlugs: ['takenos'],
    criptoyaSlugs: ['takenos'],
    customLimits: {
      daily: documentedField(
        'Opera dentro del cupo mensual de US$ 10.000 (extracción ATM TakeCard hasta US$ 750/día y US$ 250/op); ampliable enviando documentación.',
        'Operates within US$ 10,000/month receiving pool (TakeCard ATM up to US$ 750/day & US$ 250/tx); expandable with docs.',
        'docs',
        'Cupo mes · ATM US$ 750',
        'Month pool · ATM US$ 750',
      ),
      weekly: documentedField(
        'Consumos con tarjeta TakeCard de hasta US$ 20.000 semanales (configurable).',
        'TakeCard purchases up to US$ 20,000/week (configurable).',
      ),
      monthly: documentedField(
        'Límite estándar inicial de recepción: US$ 10.000/mes consolidado en USD digitales; ampliable presentando respaldos a compliance.',
        'Standard initial receiving limit: US$ 10,000/month across currencies; expandable by submitting compliance documentation.',
        'docs',
        'US$ 10.000 (base)',
        'US$ 10,000 (base)',
      ),
    },
  },
  {
    id: 'wallbit',
    name: 'Wallbit',
    kind: 'wallet',
    officialUrl: 'https://wallbit.io/',
    sourceName: 'Wallbit Help · Cuentas y Comisiones',
    sourceUrl: 'https://wallbit.io/',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD', 'USDT'],
    operations: [
      'usd_mep_ccl',
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ],
    commissionsEs: 'Spread y comisiones según plan estándar o Wallbit Pro.',
    commissionsEn: 'Spread and fees per standard or Wallbit Pro plan.',
    conditionsEs:
      'Cuenta bancaria estadounidense para cobros + conversión a ARS.',
    conditionsEn: 'US bank account rails for payouts plus ARS conversion.',
    verificationEs: 'Pasaporte/DNI vigente y verificación KYC.',
    verificationEn: 'Valid passport/ID and KYC verification.',
    comparadolarSlugs: ['wallbit', 'wallbit-pro'],
    criptoyaSlugs: ['wallbit'],
    customLimits: {
      daily: documentedField(
        'Base estándar en envíos/retiros locales o a terceros: US$ 3.000/día; planes Pro/Max y perfiles con ingresos verificados amplían a >US$ 50.000/día.',
        'Standard baseline for local/third-party transfers: US$ 3,000/day; expandable via Pro/Max plans and verified income (>US$ 50k/day).',
        'docs',
        'US$ 3.000 (base)',
        'US$ 3,000 (base)',
      ),
      monthly: documentedField(
        'Base estándar en retiros locales/terceros: US$ 6.000/mes; retiros cripto y SWIFT ampliables según plan (Classic, Pro, Max) y facturas verificadas.',
        'Standard baseline for local/third-party transfers: US$ 6,000/month; expandable by plan tier and verified invoices.',
        'docs',
        'US$ 6.000 (base)',
        'US$ 6,000 (base)',
      ),
    },
  },
  {
    id: 'global66',
    name: 'Global66',
    kind: 'wallet',
    officialUrl: 'https://www.global66.com/',
    sourceName: 'Global66 · Tarifas y Límites',
    sourceUrl: 'https://www.global66.com/ar',
    sourceType: 'official_docs',
    currencies: ['ARS', 'USD'],
    operations: ['usd_mep_ccl', 'deposit_withdraw', 'transfers'],
    commissionsEs:
      'Tipo de cambio y costo de envío informados antes de confirmar.',
    commissionsEn:
      'Exchange rate and transfer fee shown prior to confirmation.',
    conditionsEs:
      'Cuenta global multimoneda para envíos internacionales (CCL).',
    conditionsEn: 'Global multi-currency account for cross-border transfers.',
    verificationEs: 'DNI/pasaporte y validación de residencia.',
    verificationEn: 'ID/passport and residence verification.',
    comparadolarSlugs: ['global66'],
    customLimits: {
      daily: documentedField(
        'Referencia estándar de operaciones/envíos internacionales: US$ 5.000–7.500/día (cajero ATM US$ 1.000/día); editable y ampliable desde la app según verificación.',
        'Standard reference for transfers/payments: US$ 5,000–7,500/day (ATM US$ 1,000/day); adjustable and expandable in app.',
        'docs',
        'US$ 5.000 (base)',
        'US$ 5,000 (base)',
      ),
      monthly: documentedField(
        'Referencia estándar: US$ 10.000–30.000/mes según país y nivel de cuenta; ampliable presentando comprobantes de ingresos.',
        'Standard reference: US$ 10,000–30,000/month depending on country and KYC tier; expandable with income proof.',
        'docs',
        'US$ 10.000 (base)',
        'US$ 10,000 (base)',
      ),
    },
  },
];

export interface RawApiEnrichment {
  binanceUsdtArs?: {
    minQty: string;
    maxQty: string;
    minNotional: string;
    maxNotional: string;
  } | null;
  bitsoUsdtArs?: {
    minAmount: string;
    maxAmount: string;
    minValue: string;
    maxValue: string;
  } | null;
  ripioUsdtArs?: {
    minAmount: number;
    minValue: number;
  } | null;
  okxUsdtUsd?: {
    minSz: string;
    maxLmtAmt: string;
    maxMktAmt: string;
  } | null;
}

export interface ComparaDolarProviderRaw {
  slug: string;
  prettyName: string;
  logoUrl?: string;
  logo?: string;
  url?: string;
  isBank?: boolean;
  is24x7?: boolean;
  usdType?: string;
  conditions?: string | null;
  hours?: { open?: string; close?: string } | null;
}

export function buildRegulatoryRules(
  uvaValue: number | null,
  uvaDate: string | null,
  updatedAt: string,
): RegulatoryRule[] {
  const uva15k =
    uvaValue && Number.isFinite(uvaValue)
      ? `~${formatArs(15_000 * uvaValue)} (15.000 UVAs × ${formatArs(uvaValue)}${uvaDate ? ` al ${uvaDate}` : ''})`
      : '15.000 UVAs diarias (actualización diaria según índice BCRA)';

  const uva15kEn =
    uvaValue && Number.isFinite(uvaValue)
      ? `~${formatArs(15_000 * uvaValue)} (15,000 UVAs × ${formatArs(uvaValue)}${uvaDate ? ` on ${uvaDate}` : ''})`
      : '15,000 UVAs per day (updated daily by BCRA index)';

  return [
    {
      id: 'bcra-transfer-ars',
      authority: 'BCRA',
      category: 'operational_limit',
      titleEs: 'Transferencias inmediatas en ARS (piso operativo)',
      titleEn: 'Immediate ARS transfers (operational floor)',
      summaryEs:
        'Las entidades financieras y PSP deben garantizar como mínimo este límite diario por cuenta para transferencias electrónicas en pesos, con posibilidad de solicitar ampliación temporal.',
      summaryEn:
        'Financial entities and PSPs must guarantee at least this daily per-account floor for electronic ARS transfers, with temporary limit increases available upon notice.',
      amountTextEs: uva15k,
      amountTextEn: uva15kEn,
      noteEs:
        'Límite operativo real: por encima de este piso cada banco/billetera define si requiere preaviso o validación adicional.',
      noteEn:
        'Real operational limit: above this floor each bank/wallet defines pre-notice or extra security checks.',
      sourceUrl:
        'https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Transferencias_3_0.asp',
      updatedAt,
    },
    {
      id: 'bcra-transfer-usd',
      authority: 'BCRA',
      category: 'operational_limit',
      titleEs: 'Transferencias inmediatas en USD o EUR',
      titleEn: 'Immediate USD or EUR transfers',
      summaryEs:
        'Tope diario estándar por defecto en canales electrónicos para transferencias en moneda extranjera entre cuentas bancarias.',
      summaryEn:
        'Standard default daily limit on electronic channels for foreign-currency transfers between bank accounts.',
      amountTextEs: 'US$ 12.500 diarios por cuenta (ampliable con aviso)',
      amountTextEn: 'US$ 12,500 per day per account (expandable on notice)',
      noteEs:
        'Límite operativo real: para montos superiores se debe gestionar ampliación temporal con la entidad.',
      noteEn:
        'Real operational limit: larger amounts require requesting a temporary limit increase.',
      sourceUrl:
        'https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Transferencias_3_0.asp',
      updatedAt,
    },
    {
      id: 'bcra-mlc-persona-humana',
      authority: 'BCRA',
      category: 'operational_limit',
      titleEs: 'Acceso al Mercado Libre de Cambios (Dólar Oficial)',
      titleEn: 'Official FX market access (MLC)',
      summaryEs:
        'Personas humanas residentes pueden adquirir moneda extranjera mediante débito en cuenta bancaria local, cumpliendo requisitos de consistencia de ingresos/activos y declaraciones juradas vigentes.',
      summaryEn:
        'Resident individuals may buy foreign currency via local bank debit subject to income/asset consistency and active BCRA FX declarations.',
      amountTextEs:
        'Según consistencia patrimonial e incompatibilidades cruzadas vigentes',
      amountTextEn:
        'Subject to declared asset consistency and active cross-market rules',
      noteEs:
        'Verificar restricciones cruzadas vigentes (p. ej. plazos entre dólar oficial y MEP/CCL o cargos directivos según Com. BCRA).',
      noteEn:
        'Check active cross-market rules (such as holding/cool-down rules between official USD and MEP/CCL).',
      sourceUrl: 'https://www.bcra.gob.ar/Pdfs/Texord/t-excam.pdf',
      updatedAt,
    },
    {
      id: 'arca-mensual-psp-bancos',
      authority: 'ARCA',
      category: 'reporting_threshold',
      titleEs: 'Umbral informativo mensual (ingresos, egresos y saldos)',
      titleEn:
        'Monthly fiscal reporting threshold (inflows, outflows & balance)',
      summaryEs:
        'Bancos y billeteras virtuales (PSP) informan mensualmente a ARCA cuando los movimientos o saldos finales mensuales alcanzan o superan estos montos.',
      summaryEn:
        'Banks and digital wallets (PSPs) report monthly totals to ARCA only when monthly flows or closing balances reach these thresholds.',
      amountTextEs:
        '$ 50.000.000 (Personas humanas) · $ 30.000.000 (Personas jurídicas)',
      amountTextEn:
        '$ 50,000,000 ARS (Individuals) · $ 30,000,000 ARS (Legal entities)',
      noteEs:
        'NO es un límite operativo ni prohíbe operar: es un parámetro de reporte informativo fiscal (RG 4614/2019 y actualizaciones).',
      noteEn:
        'NOT an operational limit and does not block accounts: purely a fiscal reporting threshold (RG 4614/2019 & updates).',
      sourceUrl: 'https://www.afip.gob.ar/',
      updatedAt,
    },
    {
      id: 'arca-transferencias-individuales',
      authority: 'ARCA',
      category: 'reporting_threshold',
      titleEs: 'Parámetro de transferencias individuales y cuentas propias',
      titleEn: 'Individual transfer parameter & own-account moves',
      summaryEs:
        'Parámetro individual de transferencia bancaria/virtual; su reporte se activa de forma concurrente con los umbrales mensuales. Mover dinero entre cuentas del mismo titular no constituye ingreso gravado, aunque las entidades pueden pedir respaldo documental por Compliance/UIF.',
      summaryEn:
        'Individual transfer parameter; reporting triggers concurrently with monthly thresholds. Transfers between same-owner accounts are not taxable income, though AML/compliance teams may request proof of funds.',
      amountTextEs:
        '$ 2.500.000 por transferencia individual (concurrente con tope mensual)',
      amountTextEn:
        '$ 2,500,000 ARS per individual transfer (concurrent with monthly cap)',
      noteEs:
        'NO es un límite operativo. Conservar comprobantes de licitud (recibos, facturas, boletos de cambio) ante eventuales pedidos de cumplimiento.',
      noteEn:
        'NOT an operational limit. Keep supporting income/FX receipts for potential compliance requests.',
      sourceUrl: 'https://www.afip.gob.ar/',
      updatedAt,
    },
  ];
}

function applyApiEnrichment(
  seedId: string,
  limits: EntityLimits,
  enrichment: RawApiEnrichment,
): { limits: EntityLimits; enriched: boolean } {
  if (seedId === 'binance' && enrichment.binanceUsdtArs) {
    const b = enrichment.binanceUsdtArs;
    return {
      enriched: true,
      limits: {
        ...limits,
        perOperation: {
          status: 'api_live',
          valueEs: `Spot USDT/ARS: mín. ${b.minQty} USDT / $ ${b.minNotional} ARS · máx. ${Number(b.maxQty).toLocaleString('es-AR')} USDT por orden`,
          valueEn: `Spot USDT/ARS: min ${b.minQty} USDT / ARS ${b.minNotional} · max ${Number(b.maxQty).toLocaleString('en-US')} USDT per order`,
          sourceKind: 'api',
        },
      },
    };
  }
  if (seedId === 'bitso' && enrichment.bitsoUsdtArs) {
    const bt = enrichment.bitsoUsdtArs;
    return {
      enriched: true,
      limits: {
        ...limits,
        perOperation: {
          status: 'api_live',
          valueEs: `USDT/ARS: orden mín. ${bt.minAmount} USDT ($ ${bt.minValue} ARS) · máx. ${Number(bt.maxAmount).toLocaleString('es-AR')} USDT`,
          valueEn: `USDT/ARS: min order ${bt.minAmount} USDT (ARS ${bt.minValue}) · max ${Number(bt.maxAmount).toLocaleString('en-US')} USDT`,
          sourceKind: 'api',
        },
      },
    };
  }
  if (seedId === 'ripio' && enrichment.ripioUsdtArs) {
    const rp = enrichment.ripioUsdtArs;
    return {
      enriched: true,
      limits: {
        ...limits,
        perOperation: {
          status: 'api_live',
          valueEs: `Ripio Trade USDT/ARS: mín. ${rp.minAmount} USDT ($ ${rp.minValue.toLocaleString('es-AR')} ARS)`,
          valueEn: `Ripio Trade USDT/ARS: min ${rp.minAmount} USDT (ARS ${rp.minValue.toLocaleString('en-US')})`,
          sourceKind: 'api',
        },
      },
    };
  }
  if (seedId === 'okx' && enrichment.okxUsdtUsd) {
    const ok = enrichment.okxUsdtUsd;
    return {
      enriched: true,
      limits: {
        ...limits,
        perOperation: {
          status: 'api_live',
          valueEs: `Spot USDT-USD: mín. ${ok.minSz} USDT · orden mercado máx. US$ ${Number(ok.maxMktAmt).toLocaleString('es-AR')}`,
          valueEn: `Spot USDT-USD: min ${ok.minSz} USDT · max market order US$ ${Number(ok.maxMktAmt).toLocaleString('en-US')}`,
          sourceKind: 'api',
        },
      },
    };
  }
  return { limits, enriched: false };
}

export function mergeLiveEntityCatalog(params: {
  usdProviders: ComparaDolarProviderRaw[];
  usdtProviders: ComparaDolarProviderRaw[];
  usdcSlugs: string[];
  btcSlugs: string[];
  ethSlugs: string[];
  criptoyaUsdSlugs: string[];
  criptoyaArsSlugs: string[];
  usdtFees: UsdtFeesMap;
  uvaValue: number | null;
  enrichment: RawApiEnrichment;
  updatedAt: string;
}): EntityRecord[] {
  const {
    usdProviders,
    usdtProviders,
    usdcSlugs,
    btcSlugs,
    ethSlugs,
    criptoyaUsdSlugs,
    criptoyaArsSlugs,
    usdtFees,
    uvaValue,
    enrichment,
    updatedAt,
  } = params;

  const usdBySlug = new Map(usdProviders.map((p) => [p.slug.toLowerCase(), p]));
  const usdtBySlug = new Map(
    usdtProviders.map((p) => [p.slug.toLowerCase(), p]),
  );

  const usdcSet = new Set(usdcSlugs.map((s) => s.toLowerCase()));
  const btcSet = new Set(btcSlugs.map((s) => s.toLowerCase()));
  const ethSet = new Set(ethSlugs.map((s) => s.toLowerCase()));
  const cyUsdSet = new Set(criptoyaUsdSlugs.map((s) => s.toLowerCase()));
  const cyArsSet = new Set(criptoyaArsSlugs.map((s) => s.toLowerCase()));

  const coveredCompara = new Set<string>();
  const coveredCriptoya = new Set<string>();
  const records: EntityRecord[] = [];

  for (const seed of CURATED_ENTITIES) {
    const currencies = new Set(seed.currencies);
    const operations = new Set<EntityOperationType>(seed.operations);
    let logoUrl: string | null = null;
    let is24x7 = seed.is24x7 ?? false;
    let hoursLabel = seed.hoursLabel ?? '';
    let extraCondition = '';

    for (const cSlug of seed.comparadolarSlugs ?? []) {
      const key = cSlug.toLowerCase();
      coveredCompara.add(key);
      const usdProv = usdBySlug.get(key);
      const usdtProv = usdtBySlug.get(key);
      if (usdProv) {
        logoUrl ??= sanitizeExternalUrl(usdProv.logoUrl ?? usdProv.logo);
        if (usdProv.is24x7) is24x7 = true;
        if (!hoursLabel && usdProv.hours?.open && usdProv.hours?.close) {
          hoursLabel = `${usdProv.hours.open}–${usdProv.hours.close} ART`;
        }
        if (usdProv.conditions) extraCondition = usdProv.conditions;
        if (usdProv.usdType === 'Oficial') operations.add('usd_oficial');
        if (usdProv.usdType === 'MEP' || usdProv.usdType === 'CCL') {
          operations.add('usd_mep_ccl');
        }
      }
      if (usdtProv) {
        logoUrl ??= sanitizeExternalUrl(usdtProv.logo ?? usdtProv.logoUrl);
        currencies.add('USDT');
        operations.add('crypto_trade');
        if (usdtProv.is24x7) is24x7 = true;
      }
      if (usdcSet.has(key)) currencies.add('USDC');
      if (btcSet.has(key)) currencies.add('BTC');
      if (ethSet.has(key)) currencies.add('ETH');
    }

    const networkWithdrawFees: Record<string, number> = {};
    for (const cySlug of seed.criptoyaSlugs ?? []) {
      const key = cySlug.toLowerCase();
      coveredCriptoya.add(key);
      if (cyUsdSet.has(key)) {
        currencies.add('USD');
        currencies.add('USDT');
        operations.add('crypto_trade');
      }
      if (cyArsSet.has(key)) {
        currencies.add('ARS');
        currencies.add('USDT');
        operations.add('crypto_trade');
      }
      if (key.endsWith('p2p')) operations.add('p2p');
      const feesForSlug = usdtFees[key];
      if (feesForSlug) {
        for (const [net, feeObj] of Object.entries(feesForSlug)) {
          if (typeof feeObj?.withdraw === 'number') {
            networkWithdrawFees[net] = feeObj.withdraw;
          }
        }
      }
    }

    if (!hoursLabel) {
      hoursLabel =
        is24x7 || seed.kind === 'exchange' ? '24/7' : '10:00–17:00 ART';
    }

    const baseLimits = defaultLimits(seed.kind, uvaValue);
    const resolvedCustom =
      typeof seed.customLimits === 'function'
        ? seed.customLimits(uvaValue)
        : (seed.customLimits ?? {});
    const mergedLimits: EntityLimits = {
      ...baseLimits,
      ...resolvedCustom,
    };
    const apiResult = applyApiEnrichment(seed.id, mergedLimits, enrichment);

    const conditionsEs = extraCondition
      ? `${seed.conditionsEs} (${extraCondition})`
      : seed.conditionsEs;

    records.push({
      id: seed.id,
      slug: seed.id,
      name: seed.name,
      logoUrl,
      kind: seed.kind,
      officialUrl: sanitizeExternalUrl(seed.officialUrl),
      supportedCurrencies: Array.from(currencies),
      supportedOperations: Array.from(operations),
      limits: apiResult.limits,
      commissionsEs: seed.commissionsEs,
      commissionsEn: seed.commissionsEn,
      networkWithdrawFees:
        Object.keys(networkWithdrawFees).length > 0
          ? networkWithdrawFees
          : undefined,
      hoursLabel,
      is24x7: is24x7 || hoursLabel === '24/7',
      conditionsEs,
      conditionsEn: seed.conditionsEn,
      verificationEs: seed.verificationEs,
      verificationEn: seed.verificationEn,
      sourceName: seed.sourceName,
      sourceUrl: sanitizeExternalUrl(seed.sourceUrl),
      sourceType: apiResult.enriched ? 'official_api' : seed.sourceType,
      updatedAt,
      apiEnriched: apiResult.enriched,
      comparadolarSlugs: seed.comparadolarSlugs ?? [],
      criptoyaSlugs: seed.criptoyaSlugs ?? [],
    });
  }

  // Agregar automáticamente cualquier proveedor nuevo descubierto en ComparaDólar
  for (const p of [...usdProviders, ...usdtProviders]) {
    const key = p.slug.toLowerCase();
    if (coveredCompara.has(key)) continue;
    coveredCompara.add(key);

    const kind: EntityKind = p.isBank
      ? 'bank'
      : p.usdType === 'MEP'
        ? 'broker'
        : usdtBySlug.has(key)
          ? 'exchange'
          : 'wallet';

    const currencies = ['ARS', 'USD'];
    if (usdtBySlug.has(key)) currencies.push('USDT');
    if (usdcSet.has(key)) currencies.push('USDC');
    if (btcSet.has(key)) currencies.push('BTC');
    if (ethSet.has(key)) currencies.push('ETH');

    const ops: EntityOperationType[] = ['deposit_withdraw', 'transfers'];
    if (p.usdType === 'Oficial') ops.push('usd_oficial');
    if (p.usdType === 'MEP' || p.usdType === 'CCL') ops.push('usd_mep_ccl');
    if (usdtBySlug.has(key)) ops.push('crypto_trade');

    records.push({
      id: `cd-${key}`,
      slug: key,
      name: p.prettyName || formatFallbackExchangeName(key),
      logoUrl: sanitizeExternalUrl(p.logoUrl ?? p.logo),
      kind,
      officialUrl: sanitizeExternalUrl(p.url),
      supportedCurrencies: currencies,
      supportedOperations: ops,
      limits: defaultLimits(kind, uvaValue),
      commissionsEs:
        'Spread incluido en las cotizaciones reportadas vía API pública.',
      commissionsEn: 'Spread included in quotes reported via public API.',
      hoursLabel: p.is24x7
        ? '24/7'
        : p.hours?.open && p.hours?.close
          ? `${p.hours.open}–${p.hours.close} ART`
          : '10:00–17:00 ART',
      is24x7: Boolean(p.is24x7),
      conditionsEs:
        p.conditions ||
        'Sujeto a términos y condiciones vigentes de la plataforma.',
      conditionsEn:
        p.conditions || 'Subject to current platform terms and conditions.',
      verificationEs: 'Validación de identidad (KYC) requerida por la entidad.',
      verificationEn: 'Identity verification (KYC) required by the entity.',
      sourceName: 'ComparaDólar API (/providers)',
      sourceUrl: sanitizeExternalUrl(p.url) ?? 'https://comparadolar.ar/docs/',
      sourceType: 'aggregator_api',
      updatedAt,
      apiEnriched: false,
      comparadolarSlugs: [key],
      criptoyaSlugs: [],
    });
  }

  // Agregar automáticamente cualquier exchange adicional de CriptoYa
  const allCy = new Set([
    ...criptoyaUsdSlugs,
    ...criptoyaArsSlugs,
    ...Object.keys(usdtFees),
  ]);
  for (const rawSlug of allCy) {
    const key = rawSlug.toLowerCase();
    if (coveredCriptoya.has(key)) continue;
    coveredCriptoya.add(key);

    const isP2p = key.endsWith('p2p');
    const ops: EntityOperationType[] = [
      'crypto_trade',
      'deposit_withdraw',
      'transfers',
    ];
    if (isP2p) ops.push('p2p');

    const feesForSlug = usdtFees[key];
    const networkWithdrawFees: Record<string, number> = {};
    if (feesForSlug) {
      for (const [net, f] of Object.entries(feesForSlug)) {
        if (typeof f?.withdraw === 'number')
          networkWithdrawFees[net] = f.withdraw;
      }
    }

    records.push({
      id: `cy-${key}`,
      slug: key,
      name: formatFallbackExchangeName(key),
      logoUrl: null,
      kind: 'exchange',
      officialUrl: null,
      supportedCurrencies: [
        ...(cyArsSet.has(key) ? ['ARS'] : []),
        ...(cyUsdSet.has(key) ? ['USD'] : []),
        'USDT',
      ],
      supportedOperations: ops,
      limits: defaultLimits('exchange', uvaValue),
      commissionsEs:
        'Comisiones de trading incluidas en totalAsk/totalBid de CriptoYa; retiros por red según /api/fees.',
      commissionsEn:
        'Trading fees included in CriptoYa totalAsk/totalBid; network withdrawal fees from /api/fees.',
      networkWithdrawFees:
        Object.keys(networkWithdrawFees).length > 0
          ? networkWithdrawFees
          : undefined,
      hoursLabel: '24/7',
      is24x7: true,
      conditionsEs: 'Disponible vía mercado agregado CriptoYa.',
      conditionsEn: 'Listed via CriptoYa market aggregator.',
      verificationEs:
        'KYC requerido por la plataforma para operar fiat/cripto.',
      verificationEn: 'Platform KYC required for fiat/crypto operations.',
      sourceName: 'CriptoYa API (/api/USDT & /api/fees)',
      sourceUrl: 'https://docs.criptoya.com/argentina/',
      sourceType: 'aggregator_api',
      updatedAt,
      apiEnriched: false,
      comparadolarSlugs: [],
      criptoyaSlugs: [key],
    });
  }

  records.sort((a, b) => a.name.localeCompare(b.name, 'es-AR'));
  return records;
}

export interface EntityFilterCriteria {
  query?: string;
  kind?: EntityKind | 'all';
  currency?: string;
  operation?: EntityOperationType | 'all';
  onlySelectedPlatforms?: boolean;
  selectedBanks?: string[] | null;
  selectedExchanges?: string[] | null;
}

export function filterEntities(
  entities: EntityRecord[],
  criteria: EntityFilterCriteria,
): EntityRecord[] {
  const query = (criteria.query ?? '').trim().toLowerCase();
  const kind = criteria.kind ?? 'all';
  const currency = (criteria.currency ?? 'all').toUpperCase();
  const operation = criteria.operation ?? 'all';

  const bankSet =
    criteria.selectedBanks !== null && criteria.selectedBanks !== undefined
      ? new Set(criteria.selectedBanks.map((s) => s.toLowerCase()))
      : null;
  const exSet =
    criteria.selectedExchanges !== null &&
    criteria.selectedExchanges !== undefined
      ? new Set(criteria.selectedExchanges.map((s) => s.toLowerCase()))
      : null;

  return entities.filter((entity) => {
    if (kind !== 'all' && entity.kind !== kind) return false;
    if (
      currency !== 'ALL' &&
      !entity.supportedCurrencies.some((c) => c.toUpperCase() === currency)
    ) {
      return false;
    }
    if (
      operation !== 'all' &&
      !entity.supportedOperations.includes(operation)
    ) {
      return false;
    }

    if (
      criteria.onlySelectedPlatforms &&
      (bankSet !== null || exSet !== null)
    ) {
      const matchesBank =
        bankSet === null ||
        entity.comparadolarSlugs.some((s) => bankSet.has(s.toLowerCase()));
      const matchesEx =
        exSet === null ||
        entity.criptoyaSlugs.some((s) => exSet.has(s.toLowerCase()));
      const hasAnySlug =
        entity.comparadolarSlugs.length > 0 || entity.criptoyaSlugs.length > 0;
      if (!hasAnySlug) return false;
      if (!matchesBank && !matchesEx) return false;
      if (
        entity.comparadolarSlugs.length > 0 &&
        entity.criptoyaSlugs.length === 0 &&
        !matchesBank
      ) {
        return false;
      }
      if (
        entity.criptoyaSlugs.length > 0 &&
        entity.comparadolarSlugs.length === 0 &&
        !matchesEx
      ) {
        return false;
      }
    }

    if (query) {
      const haystack = [
        entity.name,
        entity.slug,
        entity.kind,
        entity.supportedCurrencies.join(' '),
        entity.conditionsEs,
        entity.conditionsEn,
        entity.commissionsEs,
        entity.sourceName,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}
