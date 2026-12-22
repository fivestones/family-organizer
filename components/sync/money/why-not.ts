import { roundAmount, unitPrecision, type Envelope, type UnitDefinition } from '@/lib/data';
import { heldIn } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';

// Why a button that moves money cannot be pressed yet. A form asks here, disables its button while there is an
// answer, and shows the answer under it, so the two never disagree.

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
