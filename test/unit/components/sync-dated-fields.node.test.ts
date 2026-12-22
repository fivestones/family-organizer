import { describe, expect, it } from 'vitest';
import { termsOn } from '@family-organizer/data';
import { changesFrom, fieldsOf, freshFields, likelyFrom, movedTo, termsFrom, withField } from '@/components/sync/chores/dated-fields';
import { aChore, changedFrom } from '../../utils/chores';

// The part of the chore form that holds from a day on: what a change to it changes, and what the form shows when the
// day it applies from moves.

const pans = aChore({ id: 'pans', startDate: '2027-03-01', rrule: 'FREQ=DAILY;INTERVAL=1', rotationType: 'daily', assigneeIds: ['patrick', 'anna', 'grace'], weight: 2 });
const on = (day: string, chore = pans) => fieldsOf(termsOn(chore, day));

describe('what the form changes', () => {
    it('is nothing until something is changed, however the repeat was worded when it was saved', () => {
        expect(changesFrom(pans, '2027-04-18', on('2027-04-18'), 'GBP')).toEqual({});
        expect(changesFrom(aChore({ rrule: 'RRULE:BYDAY=TU;FREQ=WEEKLY' }), '2026-03-01', fieldsOf(aChore({ rrule: 'RRULE:BYDAY=TU;FREQ=WEEKLY' })), 'GBP')).toEqual({});
    });

    it('is the people alone when one is taken off, and the worth whole when its weight changes', () => {
        const without = withField(on('2027-04-18'), { assigneeIds: ['anna', 'grace'] });
        expect(changesFrom(pans, '2027-04-18', without, 'GBP')).toEqual({ assigneeIds: ['anna', 'grace'] });
        expect(changesFrom(pans, '2027-04-18', withField(on('2027-04-18'), { weight: '3' }), 'GBP')).toEqual({ weight: 3, rewardType: 'weight', rewardAmount: null, rewardCurrency: null });
        // Put back, it is no change again.
        expect(changesFrom(pans, '2027-04-18', withField(without, { assigneeIds: ['patrick', 'anna', 'grace'], rotationOrder: ['patrick', 'anna', 'grace'] }), 'GBP')).toEqual({});
    });

    it("pays a reward in the family's main currency until another is picked", () => {
        const grabs = withField(freshFields('2027-04-18'), { isUpForGrabs: true, rewardType: 'fixed', rewardAmount: '2.50', assigneeIds: ['anna'] });
        expect(termsFrom(grabs, 'GBP')).toMatchObject({ weight: null, rewardType: 'fixed', rewardAmount: 2.5, rewardCurrency: 'GBP' });
        expect(termsFrom(withField(grabs, { rewardCurrency: 'EUR' }), 'GBP').rewardCurrency).toBe('EUR');
        expect(termsFrom(withField(grabs, { isUpForGrabs: false, weight: '1' }), 'GBP')).toMatchObject({ weight: 1, rewardType: 'weight', rewardAmount: null, rewardCurrency: null });
    });
});

describe('a rotation in the form', () => {
    it('keeps its order when someone leaves, adds someone new at the end, and goes when the chore is up for grabs', () => {
        const ordered = withField(on('2027-04-18'), { rotationOrder: ['grace', 'patrick', 'anna'] });
        expect(withField(ordered, { assigneeIds: ['anna', 'grace'] }).rotationOrder).toEqual(['grace', 'anna']);
        expect(withField(ordered, { assigneeIds: ['patrick', 'anna', 'grace', 'thomas'] }).rotationOrder).toEqual(['grace', 'patrick', 'anna', 'thomas']);
        expect(termsFrom(withField(ordered, { isUpForGrabs: true }), 'GBP')).toMatchObject({ rotationType: 'none', assigneeIds: ['patrick', 'anna', 'grace'] });
        expect(withField(withField(freshFields('2027-04-18'), { assigneeIds: ['anna', 'grace'] }), { rotates: true })).toMatchObject({ rotationType: 'daily', rotationOrder: ['anna', 'grace'] });
    });
});

describe('moving the day a change applies from', () => {
    const history = changedFrom(changedFrom(pans, '2027-04-01', { weight: 5 }), '2027-05-01', { assigneeIds: ['anna'] });

    it('shows the chore as it is on that day', () => {
        const moved = movedTo(history, on('2027-04-18', history), '2027-04-18', '2027-03-10', 'GBP');
        expect(moved).toMatchObject({ weight: '2', assigneeIds: ['patrick', 'anna', 'grace'] });
        expect(movedTo(history, moved, '2027-03-10', '2027-05-02', 'GBP')).toMatchObject({ weight: '5', assigneeIds: ['anna'] });
    });

    it('keeps what has been changed, and only that', () => {
        const changed = withField(on('2027-04-18', history), { assigneeIds: ['anna', 'grace'] });
        const moved = movedTo(history, changed, '2027-04-18', '2027-03-10', 'GBP');
        expect(moved).toMatchObject({ weight: '2', assigneeIds: ['anna', 'grace'], rotationOrder: ['anna', 'grace'], rotates: true });
        expect(changesFrom(history, '2027-03-10', moved, 'GBP')).toEqual({ assigneeIds: ['anna', 'grace'] });
    });
});

describe('the day a change most likely applies from', () => {
    it('is today, or the first day of a chore still to start, or the one day of a one-off', () => {
        expect(likelyFrom(pans, '2027-04-18')).toBe('2027-04-18');
        expect(likelyFrom(aChore({ startDate: '2027-05-01' }), '2027-04-18')).toBe('2027-05-01');
        expect(likelyFrom(aChore({ startDate: '2027-03-08', rrule: null }), '2027-04-18')).toBe('2027-03-08');
    });
});
