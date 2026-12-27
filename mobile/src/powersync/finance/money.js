import { mainFirst } from '../../lib/data';
import { formatBalances } from '../../../../lib/money-format';

// What the Finance tab says of money: amounts, and the ledger in words.

/** What is held, each currency apart and the family's main one first: "$12.00 · रु500.00". */
export function heldInWords(balances, main, units) {
  const held = Object.entries(mainFirst(balances, main)).filter(([, amount]) => amount !== 0);
  return held.length === 0 ? 'Empty' : held.map(([code, amount]) => formatBalances({ [code]: amount }, units)).join(' · ');
}

export const countOfEnvelopes = (count) => `${count} ${count === 1 ? 'envelope' : 'envelopes'}`;

const possessive = (name) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);

/**
 * The ledger as lines to read, newest first: for one person, or for everyone when `memberId` is empty. Money moved
 * between two envelopes that are both in sight is one line and not two, and is neither a gain nor a loss. `envelopes`
 * is every envelope there has been, and `nameOf` says what a person is called. `ids` are the envelopes in sight:
 * everyone's, a person's or a single one.
 */
export function ledgerLines(entries, envelopes, nameOf, memberId, ids) {
  const known = new Map(envelopes.map((envelope) => [envelope.id, envelope]));
  const inSight = (id) => ids.has(id);
  const envelopeName = (id) => known.get(id)?.name || 'an envelope';
  const ownerOf = (id) => (known.get(id)?.familyMemberId ? nameOf(known.get(id).familyMemberId) : '');
  /** An envelope, with whose it is where everyone's are listed. */
  const place = (id) => (memberId || !ownerOf(id) ? envelopeName(id) : `${possessive(ownerOf(id))} ${envelopeName(id)}`);

  return entries.flatMap((entry) => {
    const { id, type, envelopeId, sourceEnvelopeId: source, destinationEnvelopeId: destination, amount, currency, createdAt } = entry;
    if (!inSight(envelopeId)) return [];
    const isMove = type.startsWith('transfer-');
    // The other side of it is the one shown.
    if (isMove && amount < 0 && inSight(destination)) return [];

    const line = { id, createdAt, currency, amount, tone: amount < 0 ? 'negative' : 'positive' };
    const said = entry.description.trim();
    // What the app wrote for itself says nothing the line does not.
    const ownWords = [
      `Deposit to ${envelopeName(envelopeId)}`,
      `Deposit to ${ownerOf(envelopeId)}`,
      `Withdrawal from ${envelopeName(envelopeId)}`,
      `Transfer from ${envelopeName(source)} to ${envelopeName(destination)}`,
      `Transfer from ${ownerOf(source)} to ${ownerOf(destination)}`,
    ];
    line.description = ownWords.includes(said) ? '' : said;

    if (type === 'init') return [{ ...line, title: 'New envelope', where: place(envelopeId), amount: null, currency: null, description: '' }];
    if (isMove && inSight(source) && inSight(destination)) return [{ ...line, title: 'Transfer', where: `${place(source)} to ${place(destination)}`, tone: 'neutral' }];
    // Of one envelope alone, money to or from another of the same person's is out of it or into it.
    if (isMove && known.get(source)?.familyMemberId === known.get(destination)?.familyMemberId) return [{ ...line, title: 'Transfer', where: amount < 0 ? `to ${envelopeName(destination)}` : `from ${envelopeName(source)}` }];
    if (isMove && amount < 0) return [{ ...line, title: 'Sent', where: `to ${ownerOf(destination) || envelopeName(destination)}, from ${envelopeName(envelopeId)}` }];
    if (isMove) return [{ ...line, title: 'Received', where: `from ${ownerOf(source) || envelopeName(source)}, into ${envelopeName(envelopeId)}` }];
    if (type === 'deposit') return [{ ...line, title: 'Deposit', where: `into ${place(envelopeId)}` }];
    if (type === 'withdrawal-returned') return [{ ...line, title: 'Withdrawal put back', where: `into ${place(envelopeId)}` }];
    if (type === 'withdrawal') return [{ ...line, title: 'Withdrawal', where: `from ${place(envelopeId)}` }];
    return [{ ...line, title: type ? type.replace(/-/g, ' ') : 'Transaction', where: `in ${place(envelopeId)}` }];
  });
}
