import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isStaleSettlement, reviewAllowance, setAllowanceTerms, settleAllowance, unitPrecision, type Principal } from '@family-organizer/data';
import { readAllowanceBoard, toAllowanceBoard, type AllowanceBoard } from '@family-organizer/data/chores/allowance-board';
import type { TestDevice } from '@/test/utils/device';
import { household, type Household } from '@/test/utils/data-area';
import { DANA, DISHES, ELI, FAY, LAUNDRY, seedFamily } from '@/test/utils/family-fixture';
import { createTestDatabase, type TestDatabase } from '@/test/utils/postgres';

// Allowance distribution on a parent's device: which periods it offers, worked out from the device's own copy of
// the family's rows, and settling one through the real finance route, which every device then hears of by sync.

const parent: Principal = { type: 'parent', familyMemberId: DANA };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eli = { id: ELI };
const precision = (unit: string) => unitPrecision(unit);

let server: TestDatabase;
let home: Household;
beforeEach(async () => {
    server = await createTestDatabase();
    await seedFamily(server);
    await server.sql.query(`UPDATE chore_versions SET weight = 1 WHERE chore_id = $1`, [DISHES]);
    // Eli is paid $7 on Sundays from 1 March; the week to the 7th was paid before settlements were kept.
    await server.sql.query(
        `INSERT INTO allowance_terms (id, family_member_id, version, effective_from, amount, unit, rrule, start_date, payout_delay_days, created_at, request_id) SELECT gen_random_uuid(), id, 1, '2026-03-01', 7, 'USD', 'FREQ=WEEKLY;BYDAY=SU', '2026-03-01', 0, now(), gen_random_uuid() FROM family_members WHERE id = $1`,
        [ELI]
    );
    await server.sql.query(
        `INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at, allowance_awarded) VALUES
            ($1, $5, $7, '2026-03-02', '2026-03-02T08:00:00Z', true),
            ($2, $5, $7, '2026-03-09', '2026-03-09T08:00:00Z', false),
            ($3, $5, $7, '2026-03-10', NULL, false),
            ($4, $6, $8, '2026-03-09', '2026-03-09T09:00:00Z', false)`,
        [id(61), id(62), id(63), id(64), DISHES, LAUNDRY, ELI, FAY]
    );
    home = household(() => server);
});
afterEach(async () => {
    await home.close();
    await server.close();
});

const boardOn = async (device: TestDevice, asOf = '2026-03-16'): Promise<AllowanceBoard> => toAllowanceBoard(await readAllowanceBoard(device.device.db, asOf));
const reviewsOn = async (device: TestDevice, asOf?: string) =>
    reviewAllowance(eli, await boardOn(device, asOf), precision).map((review) => ({ period: `${review.periodStart}..${review.periodEnd}`, kind: review.kind, state: review.state, due: review.due }));

describe('allowance distribution', () => {
    it("offers a member's periods from the last one paid, and reads only the days it needs", async () => {
        const device = await home.deviceFor(parent);
        const board = await boardOn(device);

        expect(board.periods.filter((period) => period.memberId === ELI)).toMatchObject([
            { memberId: ELI, periodStart: '2026-03-08', periodEnd: '2026-03-14', payableOn: '2026-03-14', state: 'due' },
            { memberId: ELI, periodStart: '2026-03-15', periodEnd: '2026-03-21', payableOn: '2026-03-21', state: 'running' },
        ]);
        expect(board.completions.map((completion) => completion.id)).toEqual([id(62), id(64), id(63)]);
        expect(await reviewsOn(device)).toEqual([
            { period: '2026-03-08..2026-03-14', kind: 'new', state: 'due', due: { USD: 1 } },
            { period: '2026-03-15..2026-03-21', kind: 'new', state: 'running', due: {} },
        ]);
    });

    it('settles through the finance route, then offers the period again only when its work changes', async () => {
        const device = await home.deviceFor(parent, { online: true });

        await settleAllowance(ELI, id(900), [{ periodStart: '2026-03-08', periodEnd: '2026-03-14', basis: -1, expected: { USD: 1 }, outcome: 'paid' }]);
        expect(await server.sql.query(`SELECT amount, currency, description FROM allowance_transactions WHERE transaction_type <> 'init'`).then((result) => result.rows)).toEqual([
            { amount: 1, currency: 'USD', description: 'Allowance distribution for period ending 2026-03-14' },
        ]);

        // Until this device hears of it, a second payment from what it shows is turned away as out of date.
        const again = await settleAllowance(ELI, id(901), [{ periodStart: '2026-03-08', periodEnd: '2026-03-14', basis: -1, expected: { USD: 1 }, outcome: 'paid' }]).catch((error) => error);
        expect(isStaleSettlement(again)).toBe(true);

        await home.sync(device);
        expect(await reviewsOn(device)).toEqual([{ period: '2026-03-15..2026-03-21', kind: 'new', state: 'running', due: {} }]);

        // Wednesday is ticked late: the settled week is offered again, for the difference.
        await server.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ($1, $2, $3, '2026-03-11', '2026-03-16T08:00:00Z')`, [id(65), DISHES, ELI]);
        await home.sync(device);
        expect(await reviewsOn(device)).toEqual([
            { period: '2026-03-08..2026-03-14', kind: 'correction', state: 'due', due: { USD: 1 } },
            { period: '2026-03-15..2026-03-21', kind: 'new', state: 'running', due: {} },
        ]);
    });

    it('offers work done late in a period paid before settlements were kept for a parent to review', async () => {
        const device = await home.deviceFor(parent);
        await server.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ($1, $2, $3, '2026-03-04', '2026-03-12T08:00:00Z')`, [id(66), DISHES, ELI]);
        await home.sync(device);

        const [legacy] = reviewAllowance(eli, await boardOn(device), precision);
        expect(legacy).toMatchObject({ periodStart: '2026-03-01', kind: 'legacy', reviewReason: 'legacy-unrecorded', due: { USD: 1 } });
    });

    it('leaves out a claim someone else won, so it never holds the board open', async () => {
        const device = await home.deviceFor(parent);
        await server.sql.query(`UPDATE chore_versions SET weight = 1, reward_type = 'weight' WHERE chore_id = $1`, [LAUNDRY]);
        // Eli claimed the laundry Fay had already done that morning.
        await server.sql.query(`INSERT INTO chore_completions (id, chore_id, completed_by, date_due, completed_at) VALUES ($1, $2, $3, '2026-03-09', '2026-03-09T18:00:00Z')`, [id(67), LAUNDRY, ELI]);
        await home.sync(device);

        const [week] = reviewAllowance(eli, await boardOn(device), precision);
        expect(week).toMatchObject({ periodStart: '2026-03-08', kind: 'new', upForGrabsWeight: 0, due: { USD: 1 } });
    });
});

it('offers one correction, on every device, for an allowance changed partway through a week already paid', async () => {
    const other = await home.deviceFor(parent);
    const device = await home.deviceFor(parent, { online: true });
    const week = { periodStart: '2026-03-08', periodEnd: '2026-03-14' };
    await settleAllowance(ELI, id(900), [{ ...week, basis: -1, expected: { USD: 1 }, outcome: 'paid' }]);
    // $7 until Tuesday, then $21: three sevenths of one and four of the other are $15, of which one job in seven is done.
    await setAllowanceTerms({ memberId: ELI, requestId: id(901), basis: 1, effectiveFrom: '2026-03-11', amount: 21, unit: 'USD', schedule: { rrule: 'FREQ=WEEKLY;BYDAY=SU', startDate: '2026-03-01', delayDays: 0 } });
    for (const each of [device, other]) await home.sync(each);

    const offered = async (on: TestDevice) => reviewAllowance(eli, await boardOn(on), precision).filter((review) => review.kind === 'correction');
    for (const each of [device, other]) {
        expect(await offered(each)).toMatchObject([{ ...week, basis: 0, base: { USD: 15 }, due: { USD: 1.14 }, baseChange: { since: '2026-03-11', from: { USD: 7 }, to: { USD: 15 } } }]);
    }
    const [review] = await offered(device);
    const correction = [{ ...week, basis: 0, expected: review!.due, outcome: 'paid' as const }];
    await settleAllowance(ELI, id(902), correction);
    expect((await settleAllowance(ELI, id(902), correction)).repeated).toBe(true);
    // The second device pays what it still shows, and is turned away.
    expect(isStaleSettlement(await settleAllowance(ELI, id(903), correction).catch((error) => error))).toBe(true);

    for (const each of [device, other]) await home.sync(each);
    for (const each of [device, other]) expect(await offered(each)).toEqual([]);
    expect((await server.sql.query(`SELECT amount FROM allowance_transactions WHERE transaction_type <> 'init' ORDER BY created_at, amount`)).rows).toEqual([{ amount: 1 }, { amount: 1.14 }]);
});

it('keeps a fixed reward visible when the family payday starts after it', async () => {
    await server.sql.query("UPDATE chore_versions SET reward_type='fixed', reward_amount=20, reward_currency='NPR' WHERE chore_id=$1", [LAUNDRY]);
    const device = await home.deviceFor(parent);
    expect((await boardOn(device)).unscheduled).toEqual([{ memberId: FAY, day: '2026-03-09', choreId: LAUNDRY, amount: 20, unit: 'NPR' }]);
});

it('previews work marked early in its own future period without making that period payable', async () => {
    await server.sql.query("INSERT INTO chore_completions (id,chore_id,completed_by,date_due,completed_at) VALUES ($1,$2,$3,'2026-03-15','2026-03-14T09:00:00Z')",[id(88),DISHES,ELI]);
    const device = await home.deviceFor(parent);
    expect(await reviewsOn(device,'2026-03-14')).toEqual([
        { period:'2026-03-08..2026-03-14',kind:'new',state:'due',due:{USD:1} },
        { period:'2026-03-15..2026-03-21',kind:'new',state:'running',due:{USD:1} },
    ]);
});

it('edits and cancels a multi-chore break across devices without removing existing checkoffs',async()=>{
    const {saveTimeOff,assigneesOn} = await import('@family-organizer/data');
    const tablet=await home.deviceFor(parent);
    const trip={memberId:ELI,choreIds:[DISHES,LAUNDRY],firstDay:'2026-03-10',returnDay:'2026-03-13'};
    await saveTimeOff(trip);
    expect(await home.sync(tablet)).toEqual([{ok:true}]);
    const phone=await home.deviceFor(parent);
    const jobs=(await boardOn(phone)).chores.filter(c=>trip.choreIds.includes(c.id));
    expect(jobs.map(c=>assigneesOn(c,new Date('2026-03-11')))).toEqual([[FAY],[FAY]]);
    const groupId=jobs[0]!.timeOff![0]!.groupId;
    await expect(saveTimeOff({...trip,groupId,firstDay:'2026-03-09'})).rejects.toThrow(/existing checkoff/);
    await saveTimeOff({...trip,groupId,returnDay:'2026-03-11'});
    expect(await home.sync(phone)).toEqual([{ok:true}]);
    await home.sync(tablet);
    expect((await boardOn(tablet)).chores.find(c=>c.id===DISHES)?.timeOff?.[0]?.returnDay).toBe('2026-03-11');
    await saveTimeOff({...trip,groupId,choreIds:[]});
    expect(await home.sync(phone)).toEqual([{ok:true}]);
    expect((await boardOn(phone)).chores.every(c=>!c.timeOff?.length)).toBe(true);
});

it('records only the remaining eligible joint participants once, keeping separate histories', async () => {
    const {completeJointChore,saveTimeOff,reviewDay}=await import('@family-organizer/data');
    await server.sql.query('UPDATE chore_versions SET is_joint=true WHERE chore_id=$1',[DISHES]);
    const tablet=await home.deviceFor(parent);
    const input={choreId:DISHES,memberIds:[ELI,FAY,FAY],day:'2026-03-09',recorder:DANA};
    expect(await completeJointChore(input)).toEqual([FAY]);
    expect(await completeJointChore(input)).toEqual([]);
    await expect(completeJointChore({...input,choreId:LAUNDRY})).rejects.toThrow(/joint/);
    expect(await home.sync(tablet)).toEqual([{ok:true}]);
    expect((await server.sql.query('SELECT actor_id FROM history_events')).rows).toEqual([{actor_id:DANA}]);
    await saveTimeOff({memberId:FAY,choreIds:[DISHES],firstDay:'2026-03-11',returnDay:'2026-03-12'});
    await expect(completeJointChore({...input,day:'2026-03-11'})).rejects.toThrow(/Confirm/);
    expect(await completeJointChore({...input,day:'2026-03-11',earlyFor:'2026-03-11'})).toEqual([ELI]);
    expect(await home.sync(tablet)).toEqual([{ok:true},{ok:true}]);
    const phone=await home.deviceFor({type:'kid',familyMemberId:ELI});
    const board=await boardOn(phone);
    expect(reviewDay(board.chores,board.completions,input.day).done.filter(id=>id===DISHES)).toHaveLength(2);
    await expect(completeJointChore({...input,recorder:ELI})).rejects.toThrow(/parent/);
});
