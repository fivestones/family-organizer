import { getDefaultRecurrenceUiState, normalizeRrule, serializeRecurrenceToRrule, type RecurrenceUiState } from '@/lib/recurrence';
import { changesBetween, choreStart, repeats, termsOn, type Chore, type ChoreChanges, type ChoreTerms, type Day, type RotationType } from '@/lib/data';
import { savedRepeat } from './recurrence-start';

// The part of the chore form that holds from a day on: when it repeats, who does it and what it is worth. The rest of
// the form, its title, description, time of day and length, is about every day it is due.

/** These fields as they are typed. */
export interface DatedFields {
    startDate: Day;
    repeat: RecurrenceUiState;
    /** As they were picked. A rotation has an order of its own. */
    assigneeIds: readonly string[];
    rotates: boolean;
    rotationType: RotationType;
    rotationOrder: readonly string[];
    isJoint: boolean;
    isUpForGrabs: boolean;
    weight: string;
    rewardType: 'fixed' | 'weight';
    rewardAmount: string;
    /** `null` for the family's main one, until someone picks another. */
    rewardCurrency: string | null;
}

/** What the form gives a chore: whether it has stopped is not the form's to say. */
export type FormTerms = Omit<ChoreTerms, 'isEnded'>;

/** What a new chore's form starts out with. */
export const freshFields = (startDate: Day): DatedFields => ({
    startDate,
    repeat: { ...getDefaultRecurrenceUiState(startDate), mode: 'daily' },
    assigneeIds: [],
    rotates: false,
    rotationType: 'none',
    rotationOrder: [],
    isJoint: false,
    isUpForGrabs: false,
    weight: '0',
    rewardType: 'weight',
    rewardAmount: '',
    rewardCurrency: null,
});

const typed = (value: number | null) => (value === null ? '' : String(value));

/** A saved chore's terms, as the form shows them. */
export function fieldsOf(terms: ChoreTerms): DatedFields {
    const rotates = terms.rotationType !== 'none';
    return {
        startDate: terms.startDate,
        repeat: savedRepeat(terms.rrule, terms.startDate),
        assigneeIds: [...terms.assigneeIds],
        rotates,
        rotationType: terms.rotationType,
        rotationOrder: rotates ? [...terms.assigneeIds] : [],
        isJoint: terms.isJoint,
        isUpForGrabs: terms.isUpForGrabs,
        weight: typed(terms.weight),
        rewardType: terms.rewardType,
        rewardAmount: typed(terms.rewardAmount),
        rewardCurrency: terms.rewardCurrency || null,
    };
}

/**
 * The fields after one of them changes, with what depends on it put right. A rotation has everyone in it once, someone
 * new at its end, and a chore up for grabs has none.
 */
export function withField(fields: DatedFields, changes: Partial<DatedFields>): DatedFields {
    const next = { ...fields, ...changes };
    if (!next.rotates || next.isUpForGrabs) return { ...next, rotationType: 'none', rotationOrder: [] };
    const stay = next.rotationOrder.filter((id) => next.assigneeIds.includes(id));
    return { ...next, rotationOrder: [...stay, ...next.assigneeIds.filter((id) => !stay.includes(id))], rotationType: next.rotationType === 'none' ? 'daily' : next.rotationType };
}

/** The terms the fields give. An amount that is no number comes out as `NaN`, for the form to refuse. */
export function termsFrom(fields: DatedFields, mainCurrency: string): FormTerms {
    const rotates = fields.rotates && !fields.isUpForGrabs;
    const fixed = fields.isUpForGrabs && fields.rewardType === 'fixed';
    const weight = fields.weight.trim();
    return {
        startDate: fields.startDate,
        rrule: normalizeRrule(serializeRecurrenceToRrule(fields.repeat, fields.startDate)) || null,
        // In the order of its rotation where it rotates, as they were picked otherwise.
        assigneeIds: rotates ? fields.rotationOrder : fields.assigneeIds,
        rotationType: rotates ? fields.rotationType : 'none',
        isJoint: fields.isJoint,
        isUpForGrabs: fields.isUpForGrabs,
        rewardType: fixed ? 'fixed' : 'weight',
        weight: fixed || weight === '' ? null : parseFloat(weight),
        rewardAmount: fixed ? parseFloat(fields.rewardAmount) : null,
        rewardCurrency: fixed ? (fields.rewardCurrency ?? mainCurrency) : null,
    };
}

/**
 * What the form changes about a chore as it is on a day. The chore is read through the form too, so a repeat saved in
 * other words than the form's own is not a change.
 */
export function changesFrom(chore: Chore, on: Day, fields: DatedFields, mainCurrency: string): ChoreChanges {
    const terms = termsOn(chore, on);
    return changesBetween({ ...terms, ...termsFrom(fieldsOf(terms), mainCurrency) }, termsFrom(fields, mainCurrency));
}

/** The form's fields when the day its changes apply from moves: the chore as it is on the new day, with what has been changed kept. */
export function movedTo(chore: Chore, fields: DatedFields, from: Day, to: Day, mainCurrency: string): DatedFields {
    const changes = changesFrom(chore, from, fields, mainCurrency);
    const fresh = fieldsOf(termsOn(chore, to));
    const kept = (field: keyof ChoreTerms) => changes[field] !== undefined;
    return withField(fresh, {
        ...(kept('startDate') && { startDate: fields.startDate, repeat: fields.repeat }),
        ...(kept('assigneeIds') && { assigneeIds: fields.assigneeIds, rotationOrder: fields.rotationOrder }),
        ...(kept('rotationType') && { rotates: fields.rotates, rotationType: fields.rotationType, rotationOrder: fields.rotationOrder }),
        ...(kept('isJoint') && { isJoint: fields.isJoint }),
        ...(kept('isUpForGrabs') && { isUpForGrabs: fields.isUpForGrabs }),
        ...(kept('weight') && { weight: fields.weight, rewardType: fields.rewardType, rewardAmount: fields.rewardAmount, rewardCurrency: fields.rewardCurrency }),
    });
}

/** The day a change to a chore most likely applies from: today, or its first day when that is still to come or its only one. */
export function likelyFrom(chore: Chore, today: Day): Day {
    const start = choreStart(chore);
    return !repeats(chore) || start > today ? start : today;
}
