import type { UnitDefinition } from '../units/types';

// Which currency is meant when nobody has said. The family has one main currency, and every money form starts from it.
// Nothing here reads a database: a screen hands over what it has.

type UnitRule = Pick<UnitDefinition, 'code' | 'isMonetary'>;

const upper = (code: string) => code.trim().toUpperCase();

let isoCodes: ReadonlySet<string> | null = null;

/** Whether a code is a real currency's, from ISO 4217: GBP, AUD, NPR. */
export function isCurrencyCode(code: string): boolean {
    if (!isoCodes) {
        // An engine without the list takes any three letters, which is what the app did before.
        const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : null;
        if (!supported) return /^[A-Z]{3}$/.test(upper(code));
        isoCodes = new Set(supported);
    }
    return isoCodes.has(upper(code));
}

/** Every real currency's code, for a list to choose from. */
export function currencyCodes(): string[] {
    return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('currency') : [];
}

/**
 * Whether a unit is money, which can be exchanged, and not a count of something. The family's own definition decides.
 * A code nobody has defined is money when it is a real currency's, however it came to be typed.
 */
export function isMoney(code: string, units: readonly UnitRule[] = []): boolean {
    const definition = units.find((unit) => upper(unit.code) === upper(code));
    return definition ? definition.isMonetary : isCurrencyCode(code);
}

/** What a currency or unit is called: the family's own name for it, or a currency's in the device's language. */
export function currencyName(code: string, units: readonly Pick<UnitDefinition, 'code' | 'name'>[] = [], locale?: string): string {
    const own = units.find((unit) => upper(unit.code) === upper(code))?.name?.trim();
    if (own) return own;
    try {
        return new Intl.DisplayNames(locale ?? [], { type: 'currency' }).of(upper(code)) ?? upper(code);
    } catch {
        return upper(code);
    }
}

// Where each currency is what people are paid in. No engine offers this, so the places are written out.
const REGIONS: Record<string, string> = {
    AED: 'AE', AFN: 'AF', ALL: 'AL', AMD: 'AM', AOA: 'AO', ARS: 'AR', AUD: 'AU CC CX HM KI NF NR TV', AZN: 'AZ', BAM: 'BA', BBD: 'BB',
    BDT: 'BD', BHD: 'BH', BIF: 'BI', BMD: 'BM', BND: 'BN', BOB: 'BO', BRL: 'BR', BSD: 'BS', BTN: 'BT', BWP: 'BW', BYN: 'BY', BZD: 'BZ',
    CAD: 'CA', CDF: 'CD', CHF: 'CH LI', CLP: 'CL', CNY: 'CN', COP: 'CO', CRC: 'CR', CUP: 'CU', CVE: 'CV', CZK: 'CZ', DJF: 'DJ',
    DKK: 'DK FO GL', DOP: 'DO', DZD: 'DZ', EGP: 'EG', ERN: 'ER', ETB: 'ET',
    EUR: 'AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM TF VA XK YT',
    FJD: 'FJ', FKP: 'FK', GBP: 'GB GG IM JE', GEL: 'GE', GHS: 'GH', GIP: 'GI', GMD: 'GM', GNF: 'GN', GTQ: 'GT', GYD: 'GY', HKD: 'HK',
    HNL: 'HN', HTG: 'HT', HUF: 'HU', IDR: 'ID', ILS: 'IL PS', INR: 'IN', IQD: 'IQ', IRR: 'IR', ISK: 'IS', JMD: 'JM', JOD: 'JO', JPY: 'JP',
    KES: 'KE', KGS: 'KG', KHR: 'KH', KMF: 'KM', KPW: 'KP', KRW: 'KR', KWD: 'KW', KYD: 'KY', KZT: 'KZ', LAK: 'LA', LBP: 'LB', LKR: 'LK',
    LRD: 'LR', LSL: 'LS', LYD: 'LY', MAD: 'EH MA', MDL: 'MD', MGA: 'MG', MKD: 'MK', MMK: 'MM', MNT: 'MN', MOP: 'MO', MRU: 'MR', MUR: 'MU',
    MVR: 'MV', MWK: 'MW', MXN: 'MX', MYR: 'MY', MZN: 'MZ', NAD: 'NA', NGN: 'NG', NIO: 'NI', NOK: 'BV NO SJ', NPR: 'NP',
    NZD: 'CK NU NZ PN TK', OMR: 'OM', PAB: 'PA', PEN: 'PE', PGK: 'PG', PHP: 'PH', PKR: 'PK', PLN: 'PL', PYG: 'PY', QAR: 'QA', RON: 'RO',
    RSD: 'RS', RUB: 'RU', RWF: 'RW', SAR: 'SA', SBD: 'SB', SCR: 'SC', SDG: 'SD', SEK: 'SE', SGD: 'SG', SHP: 'AC SH TA', SLE: 'SL',
    SOS: 'SO', SRD: 'SR', SSP: 'SS', STN: 'ST', SYP: 'SY', SZL: 'SZ', THB: 'TH', TJS: 'TJ', TMT: 'TM', TND: 'TN', TOP: 'TO', TRY: 'TR',
    TTD: 'TT', TWD: 'TW', TZS: 'TZ', UAH: 'UA', UGX: 'UG',
    USD: 'AS BQ EC FM GU IO MH MP PR PW SV TC TL UM US VG VI ZW',
    UYU: 'UY', UZS: 'UZ', VES: 'VE', VND: 'VN', VUV: 'VU', WST: 'WS', XAF: 'CF CG CM GA GQ TD', XCD: 'AG AI DM GD KN LC MS VC',
    XCG: 'CW SX', XOF: 'BF BJ CI GW ML NE SN TG', XPF: 'NC PF WF', YER: 'YE', ZAR: 'ZA', ZMW: 'ZM',
};

/** The currency of the place a device is set to: GBP for en-GB, AUD for en-AU. `null` when it names no place we know. */
export function currencyOfLocale(locale: string): string | null {
    let region: string | undefined;
    try {
        // A bare language, such as `en`, stands for the place it is most spoken in.
        region = new Intl.Locale(locale).maximize().region;
    } catch {
        return null;
    }
    if (!region) return null;
    const found = Object.entries(REGIONS).find(([, regions]) => regions.split(' ').includes(region!));
    return found ? found[0] : null;
}

/** How often each currency has been used in the ledger. */
export interface CurrencyUse {
    currency: string;
    /** Entries that moved something. The row an envelope opens with moves nothing, and is not one. */
    entries: number;
    /** ISO 8601: the last of them. */
    latest: string;
}

/**
 * The family's main currency: the one a parent chose, or else the money most of the ledger is in, or else, for a
 * family with no money yet, the currency of the place this device is set to.
 */
export function mainCurrencyOf(input: { chosen: string | null; uses: readonly CurrencyUse[]; units: readonly UnitRule[]; locale: string }): string {
    if (input.chosen) return upper(input.chosen);
    const money = input.uses
        .filter((use) => use.entries > 0 && isMoney(use.currency, input.units))
        .sort((a, b) => b.entries - a.entries || b.latest.localeCompare(a.latest) || a.currency.localeCompare(b.currency));
    return money[0] ? upper(money[0].currency) : (currencyOfLocale(input.locale) ?? 'USD');
}

type Balances = Readonly<Record<string, number>>;

/** Balances in the order every screen lists them: the main currency first, then the rest by their codes. */
export function mainFirst(balances: Balances, main: string): Record<string, number> {
    return Object.fromEntries(Object.entries(balances).sort(([a], [b]) => Number(upper(b) === upper(main)) - Number(upper(a) === upper(main)) || a.localeCompare(b)));
}

/** The currencies there is something of to take out, in the order they are listed. */
export function spendable(balances: Balances, main: string): string[] {
    return Object.entries(mainFirst(balances, main)).filter(([, amount]) => amount > 0).map(([currency]) => currency);
}

/** Which envelope money comes out of: the one chosen, or else the only one with anything in it, about which nobody is asked. */
export function sourceEnvelope<Held extends { id: string; balances: Balances }>(envelopes: readonly Held[], chosenId: string | null): Held | undefined {
    const chosen = envelopes.find(({ id }) => id === chosenId);
    if (chosen || envelopes.length === 1) return chosen ?? envelopes[0];
    const holding = envelopes.filter(({ balances }) => Object.values(balances).some((amount) => amount > 0));
    return holding.length === 1 ? holding[0] : undefined;
}

/**
 * The currency a withdrawal or a transfer starts on. With only one there, that one, and nobody is asked. With
 * several, the main currency if it is among them, and otherwise none: the person has to say.
 */
export function startingCurrency(balances: Balances, main: string): string | null {
    const held = spendable(balances, main);
    if (held.length === 1) return held[0]!;
    return held.find((currency) => upper(currency) === upper(main)) ?? null;
}

/** What a currency picker offers: the main currency, then the ones the family has turned on, defined, or holds. */
export function currencyChoices(input: { main: string; enabled?: readonly string[]; units?: readonly UnitRule[]; held?: readonly string[] }): string[] {
    const main = upper(input.main);
    const others = new Set([...(input.enabled ?? []), ...(input.units ?? []).map((unit) => unit.code), ...(input.held ?? [])].map(upper));
    others.delete(main);
    others.delete('');
    return [main, ...Array.from(others).sort()];
}
