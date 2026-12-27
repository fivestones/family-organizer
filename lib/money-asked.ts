import { roundAmount, startingCurrency, unitPrecision, type Envelope, type UnitDefinition } from '@family-organizer/data';
import { heldIn } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';

// What a form that moves money has been told, and why its button cannot be pressed yet. A form asks here, disables its
// button while there is an answer, and shows the answer beside it, so the two never disagree. The web's forms and the
// phone's both do.

/** What the person has said of the money to move. The currency is `null` until they choose one themselves. */
export interface MoneyAsked {
    currency: string | null;
    amount: string;
}

export const NOTHING_ASKED: MoneyAsked = { currency: null, amount: '' };

/** The currency that will be moved: the one chosen, or else the one the envelope starts on. */
export const currencyAsked = (asked: MoneyAsked, from: Envelope | null | undefined, main: string): string | null => asked.currency ?? (from ? startingCurrency(from.balances, main) : null);

/** This device has just moved money in or out of the envelope, and has not been sent what it holds now. */
export const WAITING = 'Waiting for the new balance';

/** What is wrong with an amount as it was typed, or `null` for one that can be moved. */
export function whyNotAmount(typed: string, currency: string, units: readonly UnitDefinition[]): string | null {
    const amount = Number(typed);
    if (!typed.trim() || !Number.isFinite(amount)) return 'Enter an amount';
    if (amount <= 0) return 'Enter an amount above zero';
    const places = unitPrecision(currency, units);
    if (roundAmount(amount, places) !== amount) return places === 0 ? `${currency} is counted in whole numbers` : `${currency} is counted to ${places} decimal places`;
    return null;
}

/** Why money cannot leave an envelope yet, as the form stands, or `null` when it can. */
export function whyNotMove(move: {
    from: Pick<Envelope, 'name' | 'balances'> | null | undefined;
    currency: string | null;
    /** As typed. */
    amount: string;
    isAwaited: boolean;
    units: readonly UnitDefinition[];
}): string | null {
    const { from, currency, units } = move;
    if (!from) return 'Choose an envelope';
    if (!currency) {
        const isEmpty = !Object.keys(from.balances).some((code) => heldIn(from, code, units) > 0);
        if (!isEmpty) return 'Choose a currency';
        return move.isAwaited ? WAITING : `${from.name} is empty`;
    }
    const held = heldIn(from, currency, units);
    if (held <= 0) return move.isAwaited ? WAITING : `${from.name} has no ${currency}`;
    const wrong = whyNotAmount(move.amount, currency, units);
    if (wrong) return wrong;
    if (Number(move.amount) > held) return move.isAwaited ? WAITING : `${from.name} has ${formatBalances({ [currency]: held }, [...units])}`;
    return null;
}
