import type { UnitDefinition, Withdrawal } from '@family-organizer/data';
import { formatBalances } from '@/lib/money-format';

// Money that a kid takes out of their own envelope waits for a parent to agree, since a parent is who hands it over. How
// the web and the phone both say so.

type NameOf = (memberId: string) => string;

export const amountOf = ({ amount, currency }: Pick<Withdrawal, 'amount' | 'currency'>, units: readonly UnitDefinition[]) => formatBalances({ [currency]: amount }, [...units]);

/** Those a parent has not said anything to, the oldest first. */
export const waitingFor = (withdrawals: readonly Withdrawal[], memberId?: string | null): Withdrawal[] =>
    withdrawals.filter((withdrawal) => withdrawal.outcome === null && (!memberId || withdrawal.memberId === memberId)).reverse();

/** Above every page, for a parent: "Eli wants to withdraw $5.00." */
export function withdrawalNotice(waiting: readonly Withdrawal[], nameOf: NameOf, units: readonly UnitDefinition[]): string {
    const [first] = waiting;
    if (waiting.length === 1) return `${nameOf(first!.memberId)} wants to withdraw ${amountOf(first!, units)}.`;
    const who = Array.from(new Set(waiting.map(({ memberId }) => nameOf(memberId))));
    return who.length === 1 ? `${who[0]} wants to make ${waiting.length} withdrawals.` : `${who.slice(0, -1).join(', ')} and ${who.at(-1)} want to make withdrawals.`;
}

/** What the person typed about it. What the app wrote for itself says nothing more. */
export const reasonGiven = ({ description, envelopeName }: Withdrawal): string => (['Withdrawal', `Withdrawal from ${envelopeName}`].includes(description.trim()) ? '' : description.trim());

/** Under a withdrawal in the transactions. */
export function outcomeInWords({ outcome, decidedBy, note }: Withdrawal, nameOf: NameOf): string {
    const by = (decidedBy && nameOf(decidedBy)) || 'a parent';
    if (outcome === null) return 'Waiting for a parent to agree';
    if (outcome === 'agreed') return `Agreed to by ${by}`;
    if (outcome === 'canceled') return 'Taken back';
    return `Declined by ${by}${note ? `: ${note}` : ''}`;
}

/** In the form, for whoever is not a parent. */
export const NEEDS_A_PARENT = 'A parent has to agree to this. Until one does, the money is set aside. If they decline, it goes back into the envelope.';
