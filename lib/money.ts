import type { BasePart, Envelope, ExchangeRate, UnitDefinition as DefinedUnit } from '@family-organizer/data';
import { currencyName, daysBetween, findExchangeRate, isMoney, roundAmount, unitPrecision } from '@family-organizer/data';
import { formatBalances, type UnitDefinition } from '@/lib/money-format';

// Sums over money, for the screens of the app on PowerSync. Each takes what a screen has already read — envelopes,
// unit definitions, the exchange rates last fetched — and works it out there and then. None of them asks anything
// of a database or a network: getting fresher rates is asked of the server, apart, by whoever notices they are old.

/** How long an exchange rate is taken at its word before the server is asked for a newer one. */
export const RATE_FRESH_FOR_MS = 2 * 60 * 60 * 1000;
/** How long to wait before asking for the same pair again. */
export const RATE_REFRESH_RETRY_MS = 10 * 60 * 1000;

const definitionOf = <Unit extends { code: string }>(code: string, units: readonly Unit[]): Unit | undefined => units.find((unit) => unit.code.toUpperCase() === code.toUpperCase());

/** A currency or unit in a list to choose from: `USD ($ - US Dollar)`, or `GBP (British Pound)` for one nobody has defined. */
export function currencyLabel(code: string, units: readonly DefinedUnit[], locale?: string): string {
    const symbol = definitionOf(code, units)?.symbol;
    const name = currencyName(code, units, locale);
    if (name === code) return symbol ? `${code} (${symbol})` : code;
    return symbol ? `${code} (${symbol} - ${name})` : `${code} (${name})`;
}

/** What a job pays, as people write it: £4, or £4.50. */
export function formatReward(amount: number, code: string, units: readonly UnitDefinition[]): string {
    if (!Number.isInteger(amount)) return formatBalances({ [code]: amount }, [...units]);
    const definition = definitionOf(code, units);
    if (definition) return formatBalances({ [code]: amount }, [{ ...definition, decimalPlaces: 0 }]);
    try {
        return new Intl.NumberFormat(undefined, { style: 'currency', currency: code, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);
    } catch {
        return `${amount} ${code}`;
    }
}

/** A base that changed partway through a period, by days: "9 days at £12.00 · 21 days at £14.00". `null` for one rate throughout. */
export function describeBaseSplit(parts: readonly BasePart[], units: readonly UnitDefinition[]): string | null {
    const runs: Array<{ rate: string; days: number }> = [];
    for (const part of parts) {
        const rate = part.amount && part.unit ? `at ${formatBalances({ [part.unit]: part.amount }, [...units])}` : 'with no base';
        const days = daysBetween(part.firstDay, part.lastDay) + 1;
        const last = runs[runs.length - 1];
        if (last?.rate === rate) last.days += days;
        else runs.push({ rate, days });
    }
    return runs.length > 1 ? runs.map((run) => `${run.days} ${run.days === 1 ? 'day' : 'days'} ${run.rate}`).join(' · ') : null;
}

/** What an envelope holds of a currency, as its unit counts it, which is what the screen shows and the server goes by. */
export function heldIn(envelope: Pick<Envelope, 'balances'>, code: string, units: readonly DefinedUnit[]): number {
    return roundAmount(envelope.balances?.[code] ?? 0, unitPrecision(code, units));
}

/** What a set of envelopes holds in all, by currency. */
export function totalBalances(envelopes: ReadonlyArray<Pick<Envelope, 'balances'>>): Record<string, number> {
    const totals: Record<string, number> = {};
    for (const envelope of envelopes) for (const [currency, amount] of Object.entries(envelope.balances ?? {})) totals[currency] = (totals[currency] ?? 0) + amount;
    return totals;
}

export interface CombinedBalance {
    /** All the money, in the display currency, or `null` when some of it has no rate: part of a total is not a total. */
    total: number | null;
    /** One line for each balance that is money, for the breakdown. */
    lines: string[];
    /** The currencies there is no rate for. */
    unrated: string[];
    /** Pairs whose rate is missing or old, as `FROM>TO`. Worth asking the server about once. */
    pairsNeedingRefresh: string[];
}

/**
 * A member's money as one figure in a chosen currency. It is all of the money or no figure at all, and says which
 * currency has no rate. A count of something, such as stars, is no part of it.
 */
export function combineBalances(input: { totalBalances: Readonly<Record<string, number>>; displayCurrency: string; unitDefinitions: readonly DefinedUnit[]; rates: readonly ExchangeRate[]; now?: Date }): CombinedBalance {
    const { displayCurrency, unitDefinitions, rates } = input;
    const now = (input.now ?? new Date()).getTime();
    const definitions = [...unitDefinitions];
    const result: CombinedBalance = { total: null, lines: [], unrated: [], pairsNeedingRefresh: [] };
    let total = 0;

    for (const [code, amount] of Object.entries(input.totalBalances)) {
        if (amount === 0 || !isMoney(code, unitDefinitions)) continue;
        const same = code.toUpperCase() === displayCurrency.toUpperCase();
        const found = findExchangeRate(rates, code, displayCurrency);
        const old = !same && (!found || !found.fetchedAt || now - new Date(found.fetchedAt).getTime() > RATE_FRESH_FOR_MS);
        if (old) result.pairsNeedingRefresh.push(`${code}>${displayCurrency}`);

        const original = formatBalances({ [code]: amount }, definitions);
        if (!found) {
            result.unrated.push(code);
            result.lines.push(`${original} (rate to ${displayCurrency} unavailable)`);
            continue;
        }
        const converted = amount * found.rate;
        total += converted;
        result.lines.push(`${formatBalances({ [displayCurrency]: converted }, definitions)} ${same ? `already in ${displayCurrency}` : `from ${original}`}`);
    }
    if (result.unrated.length === 0) result.total = total;
    return result;
}

/** Which of the pairs needing a refresh have not been asked about lately, noting that they are being asked about now. */
export function claimRateRefresh(pairsNeedingRefresh: readonly string[], lastAttemptMs: Map<string, number>, nowMs: number = Date.now()): string[] {
    const due = pairsNeedingRefresh.filter((pair) => nowMs - (lastAttemptMs.get(pair) ?? -Infinity) >= RATE_REFRESH_RETRY_MS);
    for (const pair of due) lastAttemptMs.set(pair, nowMs);
    return due;
}

export interface GoalProgress {
    totalValueInGoalCurrency: number | null;
    /** How far towards the goal, as a percentage. May pass a hundred. */
    percentage: number | null;
    errors: string[];
}

/** How far an envelope is towards its goal, counting whatever of its money can be turned into the goal's currency. */
export function goalProgress(envelope: Pick<Envelope, 'balances' | 'goalAmount' | 'goalCurrency'>, unitDefinitions: readonly DefinedUnit[], rates: readonly ExchangeRate[]): GoalProgress {
    const result: GoalProgress = { totalValueInGoalCurrency: null, percentage: null, errors: [] };
    if (!envelope.goalAmount || envelope.goalAmount <= 0 || !envelope.goalCurrency) {
        result.errors.push('Envelope does not have a valid savings goal set.');
        return result;
    }
    let total = 0;
    for (const [code, amount] of Object.entries(envelope.balances ?? {})) {
        if (amount === 0 || !isMoney(code, unitDefinitions)) continue;
        const found = findExchangeRate(rates, code, envelope.goalCurrency);
        if (found) total += amount * found.rate;
        else result.errors.push(`Could not find exchange rate from ${code} to ${envelope.goalCurrency}.`);
    }
    result.totalValueInGoalCurrency = total;
    result.percentage = (total / envelope.goalAmount) * 100;
    return result;
}
