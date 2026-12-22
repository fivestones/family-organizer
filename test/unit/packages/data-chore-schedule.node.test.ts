import { afterEach, describe, expect, it, vi } from 'vitest';
import { RRule, RRuleSet } from 'rrule';
import { assigneesOn, dayKey, firstCompletion, isDueOn, xpForDay } from '@family-organizer/data';
import { aChore, aCompletion } from '../../utils/chores';

// The same cases the old shared-core suite holds for its scheduling, over the data layer's own chores.

const rotating = (overrides = {}) => aChore({ rotationType: 'daily', assigneeIds: ['kid-a', 'kid-b'], ...overrides });
const at = (iso: string) => new Date(iso);

afterEach(() => vi.restoreAllMocks());

describe('when a chore is due, and for whom', () => {
    it('works a rule out once, however many times it is asked about the same day', () => {
        const parse = vi.spyOn(RRule, 'parseString');
        const between = vi.spyOn(RRuleSet.prototype, 'between');
        const chore = rotating({ startDate: '2026-01-01', rrule: 'FREQ=DAILY;INTERVAL=23', exdates: ['2026-02-16'] });

        assigneesOn(chore, at('2026-04-03T12:00:00Z'));
        assigneesOn({ ...chore, exdates: [...chore.exdates] }, at('2026-04-03T12:00:00Z'));

        expect(parse).toHaveBeenCalledTimes(1);
        expect(between).toHaveBeenCalledTimes(2);
    });

    it('takes a rotation through its assignees in their order, one a day', () => {
        const chore = rotating();
        expect(assigneesOn(chore, at('2026-03-01T12:00:00Z'))).toEqual(['kid-a']);
        expect(assigneesOn(chore, at('2026-03-02T12:00:00Z'))).toEqual(['kid-b']);
        expect(assigneesOn(chore, at('2026-03-03T12:00:00Z'))).toEqual(['kid-a']);
    });

    it('offers an up-for-grabs chore to everyone assigned, rotation or not', () => {
        expect(assigneesOn(rotating({ isUpForGrabs: true }), at('2026-03-02T09:00:00Z')).sort()).toEqual(['kid-a', 'kid-b']);
    });

    it('turns a rotation by week and by month, counting only the weeks and months it was due', () => {
        const weekly = rotating({ rotationType: 'weekly', rrule: 'FREQ=DAILY' });
        expect(assigneesOn(weekly, at('2026-03-07T12:00:00Z'))).toEqual(['kid-a']);
        expect(assigneesOn(weekly, at('2026-03-08T12:00:00Z'))).toEqual(['kid-b']);
        const monthly = rotating({ rotationType: 'monthly', rrule: 'FREQ=WEEKLY' });
        expect(assigneesOn(monthly, at('2026-03-29T12:00:00Z'))).toEqual(['kid-a']);
        expect(assigneesOn(monthly, at('2026-04-05T12:00:00Z'))).toEqual(['kid-b']);
    });

    it('skips a skipped day without moving the rotation on', () => {
        const chore = rotating({ exdates: ['2026-03-02'] });
        expect(assigneesOn(chore, at('2026-03-02T12:00:00Z'))).toEqual([]);
        expect(assigneesOn(chore, at('2026-03-03T12:00:00Z'))).toEqual(['kid-b']);
    });

    it('is due once, on its start day as UTC has it, with no rule', () => {
        const chore = aChore({ id: 'one-time', startDate: '2026-04-10', rrule: null, assigneeIds: ['kid-a'] });
        expect(isDueOn(chore, at('2026-04-10T23:59:59Z'))).toBe(true);
        expect(isDueOn(chore, at('2026-04-11T00:00:00Z'))).toBe(false);
    });

    it('is never due on a rule it cannot read', () => {
        expect(isDueOn(aChore({ rrule: 'FREQ=NONSENSE', assigneeIds: ['kid-a'] }), at('2026-03-01T12:00:00Z'))).toBe(false);
    });

    it('names a day by the UTC calendar, not the local one', () => {
        expect(dayKey(new Date('2026-03-02T23:30:00-05:00'))).toBe('2026-03-03');
    });
});

describe('which completion counts', () => {
    it('is the earliest done, and of two in the same moment the lower id', () => {
        expect(firstCompletion([{ id: 'later', completedAt: '2026-03-02T08:02:00Z' }, { id: 'earlier', completedAt: '2026-03-02T08:01:00Z' }])).toMatchObject({ id: 'earlier' });
        expect(firstCompletion([{ id: 'b', completedAt: '2026-03-02T08:01:00Z' }, { id: 'a', completedAt: '2026-03-02T08:01:00Z' }])).toMatchObject({ id: 'a' });
        expect(firstCompletion([])).toBeNull();
    });
});

describe('XP for a day', () => {
    const members = ['kid-a', 'kid-b'];
    const day = at('2026-03-02T12:00:00Z');

    it('keeps XP earned with who earned it after a skipped day is added later', () => {
        const chore = rotating({ exdates: ['2026-03-02'], weight: 3 });
        const done = [aCompletion(chore.id, 'kid-b', '2026-03-02')];
        expect(assigneesOn(chore, day)).toEqual([]);
        expect(xpForDay([chore], done, members, day)).toEqual({ 'kid-a': { current: 0, possible: 0 }, 'kid-b': { current: 3, possible: 3 } });
    });

    it('counts weighted chores, offers an unclaimed up-for-grabs to all, and gives a claimed one to its claimer alone', () => {
        const chores = [
            rotating({ id: 'standard', weight: 3, rewardType: 'weight' }),
            aChore({ id: 'ufg-unclaimed', isUpForGrabs: true, assigneeIds: members, weight: 2, rewardType: 'weight' }),
            aChore({ id: 'ufg-claimed', isUpForGrabs: true, assigneeIds: members, weight: 5, rewardType: 'weight' }),
            rotating({ id: 'fixed-reward', weight: 9, rewardType: 'fixed' }),
        ];
        const done = [aCompletion('standard', 'kid-b', '2026-03-02'), aCompletion('ufg-claimed', 'kid-a', '2026-03-02')];
        const xp = xpForDay(chores, done, members, day);
        expect(xp['kid-a']).toEqual({ current: 5, possible: 7 });
        expect(xp['kid-b']).toEqual({ current: 3, possible: 5 });
    });

    it('adds nothing possible for a negative weight, and takes XP away once it is done', () => {
        const chore = rotating({ id: 'negative', weight: -2, rewardType: 'weight' });
        const xp = xpForDay([chore], [aCompletion('negative', 'kid-b', '2026-03-02')], members, day);
        expect(xp['kid-a']).toEqual({ current: 0, possible: 0 });
        expect(xp['kid-b']).toEqual({ current: -2, possible: 0 });
    });

    it('credits only the first claim of an up-for-grabs chore claimed twice', () => {
        const chore = aChore({ id: 'ufg-duplicate', isUpForGrabs: true, assigneeIds: members, weight: 5, rewardType: 'weight' });
        const done = [
            aCompletion(chore.id, 'kid-b', '2026-03-02', { completedAt: '2026-03-02T08:02:00Z' }),
            aCompletion(chore.id, 'kid-a', '2026-03-02', { completedAt: '2026-03-02T08:01:00Z' }),
        ];
        const xp = xpForDay([chore], done, members, day);
        expect(xp['kid-a']).toEqual({ current: 5, possible: 5 });
        expect(xp['kid-b']).toEqual({ current: 0, possible: 0 });
    });

    it('ignores what was unchecked, what was marked not done, and other days', () => {
        const chore = rotating({ weight: 4, rewardType: 'weight' });
        const done = [
            aCompletion(chore.id, 'kid-b', '2026-03-02', { completedAt: null }),
            aCompletion(chore.id, 'kid-b', '2026-03-02', { completedAt: null, notDone: true }),
            aCompletion(chore.id, 'kid-b', '2026-03-03'),
        ];
        expect(xpForDay([chore], done, members, day)['kid-b']).toEqual({ current: 0, possible: 4 });
    });
});

describe('time off advances from the actual holder',()=>{
    const days = Array.from({length:10},(_,index)=>'2026-11-'+String(index+2).padStart(2,'0'));
    const off = (memberId:string,start=1,end=3)=>({id:memberId,groupId:'trip',memberId,firstDay:days[start]!,returnDay:days[end]!});
    const chore=aChore({startDate:days[0],rotationType:'daily',assigneeIds:['A','B','C'],weight:2,timeOff:[off('B')]});
    const turns=(c:typeof chore)=>days.slice(0,5).map(d=>assigneesOn(c,at(d)).join(''));
    it('advances after substitutes, holds when nobody can cover, and clears cached turns on cancellation',()=>{
        expect(assigneesOn(chore,at(days[4]!))).toEqual(['C']);
        expect(turns(chore)).toEqual(['A','C','A','B','C']);
        expect(turns({...chore,timeOff:[off('A'),off('B'),off('C')]})).toEqual(['A','','','B','C']);
        expect(turns({...chore,timeOff:[]})).toEqual(['A','B','C','A','B']);
        expect(turns({...chore,exdates:[days[1]!]})).toEqual(['A','','C','A','B']);
        expect(xpForDay([chore],[],['A','B','C'],at(days[1]!))).toMatchObject({B:{possible:0},C:{possible:2}});
    });
    it.each(['monthly','weekly'] as const)('keeps a substitute for the rest of a %s block',rotationType=>{
        const block=aChore({...chore,rotationType,timeOff:[off('A',1,2)]});
        expect(turns(block)).toEqual(['A','B','B','B','B']);
        expect(assigneesOn(block,at(rotationType==='weekly'?'2026-11-09':'2026-12-01'))).toEqual(['C']);
    });
    it('unions overlapping dates and leaves joint and optional partners in place',()=>{
        const timeOff=[off('B'),off('B',2,4)];
        expect(turns(aChore({...chore,isJoint:true,rotationType:'none',timeOff}))).toEqual(['ABC','AC','AC','AC','ABC']);
        expect(turns(aChore({...chore,isUpForGrabs:true,timeOff}))).toEqual(['ABC','AC','AC','AC','ABC']);
    });
});
