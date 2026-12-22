import { describe, expect, it } from 'vitest';
import type { ExchangeRate, UnitDefinition } from '@family-organizer/data';
import { claimRateRefresh, combineBalances, currencyLabel, formatReward, goalProgress, heldIn } from '@/lib/money';
import { WAITING, whyNotAmount, whyNotMove } from '@/components/sync/money/why-not';

const unit = (code: string, more: Partial<UnitDefinition> = {}): UnitDefinition => ({ id: code, code, name: code, symbol: '', isMonetary: true, symbolPlacement: null, symbolSpacing: null, decimalPlaces: null, ...more });
const STARS = unit('STARS', { name: 'Stars', symbol: '⭐', isMonetary: false });
const NOW = new Date('2026-10-14T12:00:00.000Z');
const rate = (baseCurrency: string, targetCurrency: string, value: number): ExchangeRate => ({ baseCurrency, targetCurrency, rate: value, fetchedAt: NOW.toISOString() }) as ExchangeRate;
const combine = (totalBalances: Record<string, number>, displayCurrency: string, rates: ExchangeRate[] = [], unitDefinitions = [STARS]) => combineBalances({ totalBalances, displayCurrency, unitDefinitions, rates, now: NOW });

describe('the combined balance', () => {
    it('is one figure when all of the money converts, and stars are no part of it', () => {
        const result = combine({ GBP: 9.47, EUR: 10, STARS: 5 }, 'GBP', [rate('USD', 'GBP', 0.8), rate('USD', 'EUR', 0.9)]);
        expect(result.total).toBeCloseTo(9.47 + 10 * (0.8 / 0.9));
        expect(result.unrated).toEqual([]);
        expect(result.lines).toHaveLength(2);
    });

    // Lucy's card read "Combined, in GBP: £9.47, €10.00". Granny's euros were typed as EUR, which defines no unit, and
    // the test stack had no internet and so no rates: the euros were money with no rate, listed beside a partial total.
    it('is no figure at all when some of the money has no rate, and says which', () => {
        const result = combine({ GBP: 9.47, EUR: 10, STARS: 5 }, 'GBP');
        expect(result.total).toBeNull();
        expect(result.unrated).toEqual(['EUR']);
        expect(result.pairsNeedingRefresh).toEqual(['EUR>GBP']);
        expect(combine({ EUR: 10, NPR: 100, GBP: 1 }, 'GBP').unrated).toEqual(['EUR', 'NPR']);
    });

    it('is the one balance there is, with nothing to convert', () => {
        expect(combine({ GBP: 9.47 }, 'GBP')).toMatchObject({ total: 9.47, unrated: [], pairsNeedingRefresh: [] });
        expect(combine({ STARS: 5 }, 'GBP')).toMatchObject({ total: 0, lines: [], unrated: [] });
    });

    it('asks for the same rate only so often', () => {
        const asked = new Map<string, number>();
        expect(claimRateRefresh(['EUR>GBP'], asked, 0)).toEqual(['EUR>GBP']);
        expect(claimRateRefresh(['EUR>GBP'], asked, 60_000)).toEqual([]);
        expect(claimRateRefresh(['EUR>GBP'], asked, 11 * 60_000)).toEqual(['EUR>GBP']);
    });

    it('counts what it can towards a goal', () => {
        expect(goalProgress({ balances: { GBP: 5, STARS: 9 }, goalAmount: 20, goalCurrency: 'GBP' }, [STARS], [])).toMatchObject({ percentage: 25, errors: [] });
    });
});

describe('amounts as people write them', () => {
    it('shows a reward in whole pounds without the pence, and otherwise with them', () => {
        expect(formatReward(4, 'GBP', [])).toBe('£4');
        expect(formatReward(4.5, 'GBP', [])).toBe('£4.50');
        expect(formatReward(4, 'USD', [unit('USD', { symbol: '$' })])).toBe('$4');
        expect(formatReward(4.5, 'USD', [unit('USD', { symbol: '$' })])).toBe('$4.50');
        expect(formatReward(4, 'STARS', [STARS])).toBe('4 ⭐');
    });

    it('names a currency in a list whether or not the family has defined it', () => {
        expect(currencyLabel('GBP', [], 'en-US')).toBe('GBP (British Pound)');
        expect(currencyLabel('STARS', [STARS], 'en-US')).toBe('STARS (⭐ - Stars)');
        expect(currencyLabel('CHOC', [], 'en-US')).toBe('CHOC');
    });

    it('reads a balance at its unit\'s precision', () => {
        expect(heldIn({ balances: { AUD: 6.06 + 7.57 } }, 'AUD', [])).toBe(13.63);
        expect(heldIn({ balances: {} }, 'AUD', [])).toBe(0);
    });
});

describe('why a button that moves money cannot be pressed', () => {
    const why = (balances: Record<string, number> | null, currency: string | null, amount = '', isAwaited = false) => whyNotMove({ from: balances && { name: 'Spend', balances }, currency, amount, isAwaited, units: [STARS] });

    it('asks for the first thing missing', () => {
        expect(why(null, null)).toBe('Choose an envelope');
        expect(why({ EUR: 10, USD: 4 }, null)).toBe('Choose a currency');
        expect(why({ GBP: 4 }, 'GBP')).toBe('Enter an amount');
        expect(why({ GBP: 4 }, 'GBP', '0')).toBe('Enter an amount above zero');
        expect(why({ GBP: 4 }, 'GBP', '1.005')).toBe('GBP is counted to 2 decimal places');
        expect(why({ STARS: 4 }, 'STARS', '1.5')).toBe('STARS is counted in whole numbers');
        expect(why({ GBP: 4 }, 'GBP', '4')).toBeNull();
    });

    it('says what the envelope has', () => {
        expect(why({}, null)).toBe('Spend is empty');
        expect(why({ EUR: 10 }, 'GBP', '1')).toBe('Spend has no GBP');
        expect(why({ GBP: 4 }, 'GBP', '4.01')).toBe('Spend has £4.00');
        // The whole of a balance that was once kept with a tail, or with a real fraction of a cent.
        expect(why({ AUD: 6.06 + 7.57 }, 'AUD', '13.63')).toBeNull();
        expect(why({ USD: 3.3366 }, 'USD', '3.34')).toBeNull();
    });

    it('says it is waiting, only where the new balance would make the difference', () => {
        expect(why({}, null, '', true)).toBe(WAITING);
        expect(why({ EUR: 10 }, 'GBP', '1', true)).toBe(WAITING);
        expect(why({ GBP: 4 }, 'GBP', '20', true)).toBe(WAITING);
        expect(why({ GBP: 4 }, 'GBP', '', true)).toBe('Enter an amount');
        expect(why({ GBP: 4 }, 'GBP', '3', true)).toBeNull();
    });

    it('holds a typed amount to its unit', () => {
        expect(whyNotAmount('abc', 'GBP', [])).toBe('Enter an amount');
        expect(whyNotAmount('10.5', 'JPY', [])).toBe('JPY is counted in whole numbers');
        expect(whyNotAmount('10.5', 'GBP', [])).toBeNull();
    });
});
