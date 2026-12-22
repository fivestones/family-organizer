import 'server-only';

import type { Selectable, Transaction } from 'kysely';
import { morningIn, toChores, toCompletion } from '@family-organizer/data/powersync/chore-rows';
import type { AllowanceTerms, Payday } from '@family-organizer/data/chores/payday';
import { readSettlementLedgerKey, type BasePart, type PeriodEvidence, type RewardPayment, type Settlement, type SettlementItem, type UnitAmounts } from '@family-organizer/data/chores/settlement';
import type { Chore, Day } from '@family-organizer/data/chores/types';
import { SETTING_DEFINITIONS } from '@family-organizer/data/settings/definitions';
import type { AllowanceSettlementsTable, Database } from '@/db/types';

// What a settlement of one member's allowance period is worked out from, read from Postgres in the transaction
// that pays it. The device works out the same from its own copy of these rows; settlement.ts does the sums for both.

type Trx = Transaction<Database>;

/** A row as a device holds it: true and false as 1 and 0, and a JSON value as its text. */
function asDeviceRow<Row extends Record<string, unknown>>(row: Row): any {
    return Object.fromEntries(
        Object.entries(row).map(([column, value]) => [column, typeof value === 'boolean' ? (value ? 1 : 0) : value !== null && typeof value === 'object' ? JSON.stringify(value) : value])
    );
}

/** Every chore, with its versions, the days it is called off for and everyone's time off. */
export async function readChoresForSettlement(trx: Trx): Promise<Chore[]> {
    const chores = (await trx.selectFrom('chores').selectAll().orderBy('sort_order').orderBy('id').execute()).map(asDeviceRow);
    const versions = await trx.selectFrom('chore_versions').selectAll().orderBy('effective_from').execute();
    const skips = await trx.selectFrom('chore_skips').selectAll().orderBy('day').execute();
    const timeOff = await trx.selectFrom('time_off').selectAll().orderBy('id').execute();
    const jobs = await trx.selectFrom('time_off_jobs').selectAll().orderBy('time_off_id').orderBy('chore_id').execute();
    const schedule = await trx.selectFrom('settings').select('value').where('name', '=', SETTING_DEFINITIONS.householdSchedule.name).executeTakeFirst();
    return toChores({
        chores,
        versions: versions.map(asDeviceRow),
        skips: skips.map(asDeviceRow),
        timeOff: timeOff.map(asDeviceRow),
        timeOffJobs: jobs.map(asDeviceRow),
        morning: morningIn(chores, schedule && JSON.stringify(schedule.value)),
    });
}

/** Every version of the family's payday, and of one member's terms, or everyone's. */
export async function readAllowanceVersions(trx: Trx, memberId?: string): Promise<{ paydays: Payday[]; terms: AllowanceTerms[] }> {
    const paydays = await trx.selectFrom('allowance_paydays').selectAll().orderBy('version').execute();
    let termsQuery = trx.selectFrom('allowance_terms').selectAll().orderBy('family_member_id').orderBy('version');
    if (memberId) termsQuery = termsQuery.where('family_member_id', '=', memberId);
    const terms = await termsQuery.execute();
    return {
        paydays: paydays.map((row) => ({
            id: row.id,
            version: row.version,
            effectiveFrom: row.effective_from,
            rrule: row.rrule,
            startDate: row.start_date,
            delayDays: row.payout_delay_days,
            createdAt: row.created_at,
            createdBy: row.created_by,
        })),
        terms: terms.map((row) => ({
            id: row.id,
            memberId: row.family_member_id,
            version: row.version,
            effectiveFrom: row.effective_from,
            amount: row.amount,
            unit: row.unit ? row.unit.trim().toUpperCase() : null,
            schedule: row.rrule && row.start_date ? { rrule: row.rrule, startDate: row.start_date, delayDays: row.payout_delay_days ?? 0 } : null,
            createdAt: row.created_at,
            createdBy: row.created_by,
        })),
    };
}

export function toSettlement(row: Selectable<AllowanceSettlementsTable>): Settlement {
    return {
        id: row.id,
        familyMemberId: row.family_member_id,
        periodStart: row.period_start,
        periodEnd: row.period_end,
        revision: row.revision,
        outcome: row.outcome,
        unit: row.unit ? row.unit.trim().toUpperCase() : null,
        baseParts: (row.base_parts as BasePart[] | null) ?? null,
        assignedWeights: (row.assigned_weights as Record<string, number> | null) ?? null,
        totalWeight: row.total_weight,
        completedWeight: row.completed_weight,
        entitlement: (row.entitlement as UnitAmounts | null) ?? null,
        paid: (row.paid as UnitAmounts) ?? {},
        edited: Boolean(row.edited),
        createdBy: row.created_by,
        createdAt: row.created_at,
    };
}

/**
 * One member's period: every completion due in it, the member's settlements of it, locked, with what the latest
 * counted, the completions their settlements of other periods counted, the rewards paid for its days, and what
 * the ledger paid for it before settlements were kept.
 */
export async function readPeriodEvidence(trx: Trx, memberId: string, periodStart: Day, periodEnd: Day, chores: readonly Chore[]): Promise<Omit<PeriodEvidence, 'base'>> {
    const completions = (await trx.selectFrom('chore_completions').selectAll().where('date_due', '>=', periodStart).where('date_due', '<=', periodEnd).orderBy('id').execute()).map(
        (row) => toCompletion(asDeviceRow(row))
    );
    const settlements = (
        await trx.selectFrom('allowance_settlements').selectAll().where('family_member_id', '=', memberId).where('period_start', '=', periodStart).orderBy('revision').forUpdate().execute()
    ).map(toSettlement);
    const latest = settlements[settlements.length - 1];
    const items: SettlementItem[] = latest
        ? (await trx.selectFrom('allowance_settlement_items').selectAll().where('settlement_id', '=', latest.id).execute()).map((row) => ({
              settlementId: row.settlement_id,
              completionId: row.completion_id,
              choreId: row.chore_id,
              dateDue: row.date_due,
              done: row.done,
              weight: row.weight,
              rewardAmount: row.reward_amount,
              rewardUnit: row.reward_unit,
              rewardPaid: row.reward_paid,
          }))
        : [];

    // What the latest settlement of each of the member's other periods counted, among this one's days.
    const elsewhere = await trx
        .selectFrom('allowance_settlement_items as item')
        .innerJoin('allowance_settlements as settlement', 'settlement.id', 'item.settlement_id')
        .select('item.completion_id')
        .where('settlement.family_member_id', '=', memberId)
        .where('settlement.period_start', '<>', periodStart)
        .where('item.date_due', '>=', periodStart)
        .where('item.date_due', '<=', periodEnd)
        .where(({ eb, selectFrom }) =>
            eb(
                'settlement.revision',
                '=',
                selectFrom('allowance_settlements as later')
                    .select((select) => select.fn.max('later.revision').as('revision'))
                    .whereRef('later.family_member_id', '=', 'settlement.family_member_id')
                    .whereRef('later.period_start', '=', 'settlement.period_start')
            )
        )
        .execute();

    const rewardPayments: RewardPayment[] = (await trx.selectFrom('allowance_reward_payments').selectAll().where('date_due', '>=', periodStart).where('date_due', '<=', periodEnd).execute()).map((row) => ({
        choreId: row.chore_id,
        dateDue: row.date_due,
        familyMemberId: row.family_member_id,
        completionId: row.completion_id,
        amount: row.amount,
        unit: row.unit,
        settlementId: row.settlement_id,
        transactionId: row.transaction_id,
    }));

    const legacyPaid: UnitAmounts = {};
    const ledger = await trx.selectFrom('allowance_transactions').select(['distribution_key', 'amount', 'currency']).where('distribution_key', 'like', `allowance:${memberId}:${periodStart}:${periodEnd}:%`).execute();
    for (const row of ledger) {
        const key = row.distribution_key ? readSettlementLedgerKey(row.distribution_key) : null;
        if (!key || key.revision !== 0) continue;
        const unit = row.currency.trim().toUpperCase();
        legacyPaid[unit] = (legacyPaid[unit] ?? 0) + row.amount;
    }

    return {
        periodStart,
        periodEnd,
        chores,
        completions,
        settlements,
        items,
        coveredElsewhere: new Set(elsewhere.map((row) => row.completion_id)),
        rewardPayments,
        legacyPaid,
    };
}
