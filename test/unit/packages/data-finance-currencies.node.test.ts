import { describe, expect, it } from 'vitest';
import {
    currencyChoices,
    currencyName,
    currencyOfLocale,
    isCurrencyCode,
    isMoney,
    mainCurrencyOf,
    mainFirst,
    sourceEnvelope,
    spendable,
    startingCurrency,
    type CurrencyUse,
} from '@family-organizer/data/finance/currencies';

const use = (currency: string, entries: number, latest = '2026-10-01T00:00:00.000Z'): CurrencyUse => ({ currency, entries, latest });
const STARS = { code: 'STARS', name: 'Stars', isMonetary: false };

describe('what is money', () => {
    it('is a real currency, however it came to be typed, and not any three letters', () => {
        for (const code of ['GBP', 'eur', ' npr ']) expect(isCurrencyCode(code)).toBe(true);
        for (const code of ['XPS', 'STARS', '', 'US']) expect(isCurrencyCode(code)).toBe(false);
        expect(isMoney('EUR')).toBe(true);
        expect(isMoney('XPS')).toBe(false);
    });

    it('is what the family says it is, when they have said', () => {
        expect(isMoney('stars', [STARS])).toBe(false);
        expect(isMoney('BUCKS', [{ code: 'BUCKS', isMonetary: true }])).toBe(true);
        expect(isMoney('USD', [{ code: 'usd', isMonetary: false }])).toBe(false);
    });

    it('is called by the family\'s own name for it, or the currency\'s', () => {
        expect(currencyName('STARS', [STARS], 'en-US')).toBe('Stars');
        expect(currencyName('gbp', [], 'en-US')).toBe('British Pound');
        expect(currencyName('CHOCOLATE', [], 'en-US')).toBe('CHOCOLATE');
    });
});

describe('the main currency', () => {
    const base = { chosen: null, uses: [], units: [], locale: 'en-US' };

    it.each([
        ['en-GB', 'GBP'],
        ['en-AU', 'AUD'],
        ['en-US', 'USD'],
        ['ne-NP', 'NPR'],
        ['de-DE', 'EUR'],
        ['en-NZ', 'NZD'],
        ['ja', 'JPY'],
        ['en', 'USD'],
        ['not a locale', 'USD'],
    ])('of a household with no money yet, on a device set to %s, is %s', (locale, currency) => {
        expect(mainCurrencyOf({ ...base, locale })).toBe(currency);
    });

    it('is the money most of the ledger is in, wherever the device says it is', () => {
        expect(mainCurrencyOf({ ...base, uses: [use('USD', 3), use('NPR', 11)] })).toBe('NPR');
        expect(mainCurrencyOf({ ...base, uses: [use('STARS', 40), use('gbp', 1)], units: [STARS] })).toBe('GBP');
        // Used as often as each other: the one used last.
        expect(mainCurrencyOf({ ...base, uses: [use('GBP', 2, '2026-10-02T00:00:00.000Z'), use('EUR', 2, '2026-10-05T00:00:00.000Z')] })).toBe('EUR');
        // Nothing but stars says nothing about money.
        expect(mainCurrencyOf({ ...base, locale: 'en-GB', uses: [use('STARS', 40)], units: [STARS] })).toBe('GBP');
    });

    it('is the one a parent chose, over all of that', () => {
        expect(mainCurrencyOf({ ...base, chosen: 'aud', uses: [use('GBP', 50)], locale: 'en-GB' })).toBe('AUD');
    });

    it('finds a currency for every place, and every currency it names is real', () => {
        const places = 'AU BR CA CH CN DK GB IN JP KR MX NO NP NZ PL SE SG TH TR US ZA'.split(' ');
        for (const place of places) {
            const currency = currencyOfLocale(`en-${place}`);
            expect([place, currency && isCurrencyCode(currency)]).toEqual([place, true]);
        }
        expect(currencyOfLocale('en-AQ')).toBeNull();
    });
});

describe('the envelope money comes out of', () => {
    const [savings, clothes, gifts] = [{ id: 'savings', balances: { USD: 5 } }, { id: 'clothes', balances: { USD: 0 } }, { id: 'gifts', balances: { NPR: 100 } }];

    it('is the only one, or the only one with anything in it, until another is chosen', () => {
        expect(sourceEnvelope([clothes], null)).toBe(clothes);
        expect(sourceEnvelope([clothes, savings], null)).toBe(savings);
        expect(sourceEnvelope([clothes, savings], 'clothes')).toBe(clothes);
    });

    it('is asked about when there are several, or nothing in any', () => {
        expect(sourceEnvelope([clothes, savings, gifts], null)).toBeUndefined();
        expect(sourceEnvelope([clothes, { ...savings, balances: {} }], null)).toBeUndefined();
    });
});

describe('the currency a form starts on', () => {
    it('is the only one there, and is not asked about', () => {
        expect(startingCurrency({ EUR: 5 }, 'GBP')).toBe('EUR');
        expect(startingCurrency({ USD: 5, GBP: 0 }, 'GBP')).toBe('USD');
    });

    it('is the main one among several, and nobody\'s guess otherwise', () => {
        expect(startingCurrency({ EUR: 10, GBP: 9.47 }, 'GBP')).toBe('GBP');
        expect(startingCurrency({ EUR: 10, USD: 9.47 }, 'GBP')).toBeNull();
        expect(startingCurrency({}, 'GBP')).toBeNull();
    });

    it('lists the main one first and the rest by their codes', () => {
        expect(Object.keys(mainFirst({ USD: 1, STARS: 2, GBP: 3, EUR: 4 }, 'gbp'))).toEqual(['GBP', 'EUR', 'STARS', 'USD']);
        expect(spendable({ USD: 1, EUR: 0, GBP: 3 }, 'GBP')).toEqual(['GBP', 'USD']);
        expect(currencyChoices({ main: 'aud', enabled: ['USD', 'NPR'], units: [STARS], held: ['aud', 'EUR', ''] })).toEqual(['AUD', 'EUR', 'NPR', 'STARS', 'USD']);
    });
});
