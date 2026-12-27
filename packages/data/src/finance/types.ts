/**
 * Money is changed by asking the server (docs/powersync-migration.md, "Money is written only by the server"). These
 * are the things that can be asked, and what comes back. A device reads envelopes, balances and the ledger from its
 * own database like anything else; it writes none of them but an envelope's name, description and goal.
 */

/**
 * One allowance period a parent settles: paid, or skipped. The server works the period out again from its own rows
 * and refuses the request, changing nothing, if it no longer comes to what the page showed.
 */
export interface AllowanceSettlementPeriod {
    /** `YYYY-MM-DD`. */
    periodStart: string;
    periodEnd: string;
    /** The latest settlement of the period the page knew of, or -1 for none. */
    basis: number;
    /** What the page offered to pay, by unit; negative to take back. */
    expected: Record<string, number>;
    outcome: 'paid' | 'skipped';
    /** What the parent chose to pay in the member's own unit instead, fixed rewards in it included. */
    amount?: number | null;
    /** The parent agreed to take money back. */
    confirmDebit?: boolean;
}

/** When periods end and the next begins, and how many days after its last day each can be paid. */
export interface AllowanceScheduleInput {
    /** A recurrence rule, without its `RRULE:` label, counted from `startDate`. */
    rrule: string;
    /** `YYYY-MM-DD`: the first day of a cycle. */
    startDate: string;
    delayDays: number;
}

/**
 * The id a request to move money is asked under. Asked again under the same one, because the answer never came, it is
 * answered as the first time and nothing more is done. `requestFinance` gives it.
 */
interface AskedOnce {
    requestId?: string;
}

export type FinanceRequest =
    /** A member's first envelope. Answers with the one they have, if they have one. */
    | { operation: 'create-initial'; familyMemberId: string }
    | (AskedOnce & {
          operation: 'create-envelope';
          familyMemberId: string;
          name: string;
          description?: string;
          isDefault: boolean;
          goalAmount?: number | null;
          goalCurrency?: string | null;
      })
    | (AskedOnce & { operation: 'deposit'; envelopeId: string; amount: number; currency: string; description?: string })
    | (AskedOnce & { operation: 'withdraw'; envelopeId: string; amount: number; currency: string; description?: string })
    /**
     * What becomes of a withdrawal that a kid made: a parent agrees to it or declines it, or the kid takes it back. For
     * the last two the money goes back into the envelope, or into their default one if that is gone.
     */
    | { operation: 'withdraw-decide'; withdrawalId: string; outcome: WithdrawalOutcome; note?: string }
    /** Between two envelopes of one member. */
    | (AskedOnce & { operation: 'transfer'; sourceEnvelopeId: string; destinationEnvelopeId: string; amount: number; currency: string })
    /** To an envelope of anyone's. */
    | (AskedOnce & { operation: 'transfer-person'; sourceEnvelopeId: string; destinationEnvelopeId: string; amount: number; currency: string; description?: string })
    /** Everything in the envelope moves to another of the same member's, and the envelope is put away. */
    | (AskedOnce & { operation: 'archive'; envelopeId: string; transferToEnvelopeId: string; newDefaultEnvelopeId?: string | null })
    /** Settles a member's periods together, or none of them. Sent again with the same `requestId`, it is answered as before. */
    | { operation: 'allowance-settle'; memberId: string; requestId: string; periods: AllowanceSettlementPeriod[] }
    /** Records that a deposit already paid a fixed reward, so that no settlement pays it again. */
    | { operation: 'allowance-reward-link'; completionId: string; transactionId: string }
    /**
     * A new version of the family's payday, covering work from its start date, and the members named in `inherit`
     * moved from their own schedules to it on that day. `basis` is the version the parent saw, 0 for none: the
     * request is refused if another was made since.
     */
    | { operation: 'allowance-payday'; requestId: string; basis: number; schedule: AllowanceScheduleInput; inherit: string[] }
    /**
     * A new version of a member's allowance terms, from `effectiveFrom`: their base, or none for rewards only, and
     * their own schedule, or none for the family's. `basis` is their latest version the parent saw, 0 for none.
     */
    | {
          operation: 'allowance-terms';
          requestId: string;
          memberId: string;
          basis: number;
          effectiveFrom: string;
          amount: number | null;
          unit: string | null;
          schedule: AllowanceScheduleInput | null;
      }
    /** Replays each of a member's ledgers and puts right a balance that disagrees with it. */
    | { operation: 'reconcile'; familyMemberId: string };

/** A new version of the payday or of a member's terms. */
export interface AllowanceVersionResult {
    version: number;
    /** The request had been carried out already, and nothing more was done. */
    repeated: boolean;
}

export interface AllowanceSettlementResult {
    /** Each period settled, at the revision written for it. */
    settled: Array<{ periodStart: string; revision: number; outcome: 'paid' | 'skipped'; paid: Record<string, number> }>;
    /** The request had been carried out already, and nothing more was done. */
    repeated: boolean;
    /** What moved, by unit, all periods together. */
    amountsByCurrency: Record<string, number>;
    envelopeId: string | null;
}

export interface ReconcileResult {
    /** Envelopes whose balance was rewritten from their ledger. */
    fixedEnvelopeIds: string[];
    /** Envelopes that hold something and have no ledger to check it against. They are left as they are. */
    unverifiableEnvelopeIds: string[];
}

/**
 * An envelope's id from the two operations that make one, the id of a ledger row from a deposit, a withdrawal or a
 * transfer, and nothing from putting an envelope away.
 */
export type FinanceResult = string | null | AllowanceSettlementResult | AllowanceVersionResult | ReconcileResult;

/** A place a member keeps money, or anything else the family counts. */
export interface Envelope {
    id: string;
    /** Whose it is. `null` for one whose member has left the family. */
    familyMemberId: string | null;
    name: string;
    description: string | null;
    goalAmount: number | null;
    goalCurrency: string | null;
    /** What it holds, by currency. A currency it holds none of is not there. */
    balances: Record<string, number>;
    /** The envelope its member's money goes into when nobody says. */
    isDefault: boolean;
}

/** One line of the ledger: something that happened to an envelope. It is never changed. */
export interface LedgerEntry {
    id: string;
    envelopeId: string;
    /** For a transfer, where the money came from and where it went. */
    sourceEnvelopeId: string | null;
    destinationEnvelopeId: string | null;
    /** `deposit`, `withdrawal`, `withdrawal-returned`, `transfer-in`, and so on. An old entry keeps the word it was written with. */
    type: string;
    /** Negative for money leaving the envelope. */
    amount: number;
    currency: string;
    description: string;
    /** The family member who made it. */
    createdBy: string | null;
    /** ISO 8601. */
    createdAt: string;
}

export type WithdrawalOutcome = 'agreed' | 'declined' | 'canceled';

/** Money that a kid took out of their own envelope, which a parent has to agree to. */
export interface Withdrawal {
    /** The id of its ledger entry. */
    id: string;
    memberId: string;
    envelopeId: string;
    envelopeName: string;
    /** Positive. */
    amount: number;
    currency: string;
    description: string;
    /** ISO 8601. */
    askedAt: string;
    /** `null` while it waits for a parent. */
    outcome: WithdrawalOutcome | null;
    decidedBy: string | null;
    decidedAt: string | null;
    /** Why it was declined, if the parent said. */
    note: string | null;
}

/** The last rate fetched between two currencies: one of `baseCurrency` is `rate` of `targetCurrency`. */
export interface ExchangeRate {
    baseCurrency: string;
    targetCurrency: string;
    rate: number;
    /** ISO 8601. */
    fetchedAt: string;
}

