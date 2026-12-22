'use client';

import { useState } from 'react';
import { RRule } from 'rrule';
import { CalendarDays } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import RecurrenceRuleForm from '@/components/RecurrenceRuleForm';
import {
    addDays,
    baseOf,
    describePayday,
    formatDay,
    memberPeriods,
    newId,
    setAllowanceTerms,
    setFamilyPayday,
    suggestedPayday,
    unitPrecision,
    upcomingCycles,
    useAllowanceBoard,
    useCurrencies,
    useFamilyMembers,
    useSettlementConnection,
    useUnitDefinitions,
    versionOn,
    type AllowanceBoard,
    type AllowanceSchedule,
    type BasePart,
    type FamilyMember,
} from '@/lib/data';
import { describeBaseSplit } from '@/lib/money';
import { formatBalances } from '@/lib/money-format';
import { useFamilyDay } from '../useFamilyDay';
import { whyNotAmount } from './why-not';
import { WhyNot } from './WhyNot';

const label = (day: string) => formatDay(day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const field = 'grid gap-1.5 text-sm font-medium';

export function PaydaySettings({ member }: { member?: FamilyMember }) {
    const { today, isLoading } = useFamilyDay();
    const board = useAllowanceBoard(today);
    const family = useFamilyMembers();
    if (board.error || family.error) return <p role="alert">Could not load payday settings.</p>;
    if (isLoading || board.isLoading || family.isLoading) return <p>Loading payday settings…</p>;
    const last = board.data.terms.filter((t) => t.memberId === member?.id).at(-1);
    return (
        <PaydayEditor
            key={[member?.id, last?.id, board.data.paydays.at(-1)?.id].join(':')}
            board={board.data}
            family={family.data}
            today={today}
            member={member}
        />
    );
}

function PaydayEditor({ board, family, member, today }: { board: AllowanceBoard; family: readonly FamilyMember[]; member?: FamilyMember; today: string }) {
    const { toast } = useToast();
    const { connected } = useSettlementConnection();
    const { data: units } = useUnitDefinitions();
    const { main } = useCurrencies().data;
    const current = board.paydays.at(-1);
    const terms = board.terms.filter((t) => t.memberId === member?.id).at(-1);
    const [own, setOwn] = useState(!!terms?.schedule);
    const [amount, setAmount] = useState(terms?.amount?.toString() ?? '');
    // The main currency, until this person's allowance says or someone types another.
    const [typedUnit, setUnit] = useState(terms?.unit ?? null);
    const unit = typedUnit ?? main;
    const [effective, setEffective] = useState(today);
    const [schedule, setSchedule] = useState<AllowanceSchedule>(terms?.schedule ?? current ?? suggestedPayday(today));
    const [busy, setBusy] = useState(false);
    const [keep, setKeep] = useState<string[]>([]);
    const editing = !member || own;
    const active = editing ? schedule : versionOn(board.paydays, effective);
    const from = member ? effective : schedule.startDate;
    const cycles = active?.startDate && from && active.rrule ? upcomingCycles(active, from, 2) : [];
    const overrides = family.filter(
        (person) =>
            versionOn(
                board.terms.filter((t) => t.memberId === person.id),
                from
            )?.schedule
    );
    const inherit = overrides.filter((person) => !keep.includes(person.id)).map((person) => person.id);
    const describeBase = (parts: readonly BasePart[]) => {
        const { amounts } = baseOf(parts, (code) => unitPrecision(code, units));
        const split = describeBaseSplit(parts, units);
        const base = Object.keys(amounts).length > 0 ? `${formatBalances(amounts, units)} base` : 'Rewards only';
        return split ? `${split} · ${base}` : base;
    };
    const preview =
        cycles.length === 2
            ? family.flatMap((person) => {
                  if (member && member.id !== person.id) return [];
                  const mine = board.terms.filter((t) => t.memberId === person.id);
                  const prior = versionOn(mine, from);
                  if (!member && prior?.schedule && !inherit.includes(person.id)) return [];
                  const next = {
                      id: 'preview',
                      memberId: person.id,
                      version: (mine.at(-1)?.version ?? 0) + 1,
                      effectiveFrom: from,
                      createdAt: '',
                      createdBy: null,
                      amount: member ? Number(amount) || null : (prior?.amount ?? null),
                      unit: member ? unit : (prior?.unit ?? null),
                      schedule: member && own ? schedule : null,
                  };
                  const paydays = member
                      ? board.paydays
                      : [
                            ...board.paydays,
                            { ...schedule, id: 'preview', effectiveFrom: from, version: (current?.version ?? 0) + 1, createdAt: '', createdBy: null },
                        ];
                  const settled = board.settlements.filter((s) => s.familyMemberId === person.id);
                  const periods = memberPeriods(
                      person.id,
                      { paydays, terms: member || prior?.schedule ? [...mine, next] : mine },
                      settled,
                      addDays(from, -1),
                      cycles[1]!.end
                  );
                  return periods
                      .filter((p) => p.review || (p.baseParts.some((part) => part.termsId === 'preview') && describeBaseSplit(p.baseParts, units)))
                      .map((p) => (
                          <li key={person.id + p.periodStart}>
                              {person.name} · {label(p.periodStart)} – {label(p.periodEnd)} · {describeBase(p.baseParts)}
                          </li>
                      ));
              })
            : [];
    // The period this person is in now, when what they get already changes partway through it.
    const now = member ? memberPeriods(member.id, board, board.settlements.filter((s) => s.familyMemberId === member.id), today, today).find((p) => p.periodStart <= today && p.periodEnd >= today) : undefined;
    const nowSplit = now ? describeBaseSplit(now.baseParts, units) : null;
    const gap = !!member && !!active && active.startDate > from;
    const whyNot = member && amount.trim() && Number(amount) !== 0 ? (unit.trim() ? whyNotAmount(amount, unit.trim(), units) : 'Choose a currency') : null;
    const save = async () => {
        setBusy(true);
        try {
            if (member)
                await setAllowanceTerms({
                    memberId: member.id,
                    requestId: newId(),
                    basis: terms?.version ?? 0,
                    effectiveFrom: effective,
                    amount: Number(amount) || null,
                    unit: Number(amount) ? unit.trim().toUpperCase() : null,
                    schedule: own ? schedule : null,
                });
            else await setFamilyPayday({ requestId: newId(), basis: current?.version ?? 0, schedule, inherit });
            toast({ title: member ? 'Allowance settings saved' : 'Family payday saved', description: 'Review any changes in Allowance Distribution.' });
        } catch (error) {
            toast({
                title: 'Could not save payday',
                description: error instanceof Error ? error.message : 'Try again when connected.',
                variant: 'destructive',
            });
        } finally {
            setBusy(false);
        }
    };
    return (
        <section className="mt-8 space-y-5 rounded-xl border bg-card p-5 shadow-sm" id={member ? 'personal-payday' : 'family-payday'}>
            <header className="flex gap-3">
                <CalendarDays className="mt-1 h-5 w-5 shrink-0 text-primary" />
                <div>
                    <h2 className="text-lg font-semibold">{member ? 'Allowance Configuration' : 'Family payday'}</h2>
                    <p className="text-sm text-muted-foreground">
                        {member
                            ? terms?.schedule
                                ? 'Individual payday'
                                : 'Uses family payday'
                            : current
                              ? describePayday(current)
                              : 'One schedule for everyone, including children who earn only fixed rewards.'}
                    </p>
                    {now && nowSplit && (
                        <p className="text-sm text-muted-foreground" data-testid="base-split">
                            {label(now.periodStart)} – {label(now.periodEnd)}: {describeBase(now.baseParts)}
                        </p>
                    )}
                </div>
            </header>
            {member && (
                <>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <label className={field}>
                            Amount per period
                            <Input type="number" min="0" step="any" placeholder="Rewards only" value={amount} onChange={(e) => setAmount(e.target.value)} />
                        </label>
                        <label className={field}>
                            Currency or unit
                            <Input list="allowance-units" placeholder="e.g. NPR" value={unit} onChange={(e) => setUnit(e.target.value.toUpperCase())} />
                        </label>
                        <datalist id="allowance-units">
                            {units.map((u) => (
                                <option key={u.code} value={u.code}>
                                    {u.name}
                                </option>
                            ))}
                        </datalist>
                        <label className={field}>
                            Effective from
                            <Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} />
                        </label>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Leave the amount blank for rewards only. A change partway through a period is shared out by days.
                    </p>
                    <label className="flex items-center gap-2 text-sm font-medium">
                        <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
                        Use an individual payday
                    </label>
                    {own && (
                        <Button variant="outline" size="sm" onClick={() => setOwn(false)}>
                            Reset to family payday
                        </Button>
                    )}
                    {!own && !active && (
                        <p className="text-sm text-amber-700">
                            Set a{' '}
                            <a href="/settings#family-payday" className="underline">
                                family payday
                            </a>{' '}
                            covering this date first.
                        </p>
                    )}
                </>
            )}
            {editing && (
                <>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className={field}>
                            First day of work
                            <Input type="date" value={schedule.startDate} onChange={(e) => setSchedule({ ...schedule, startDate: e.target.value })} />
                        </label>
                        <label className={field}>
                            Days to wait after each period
                            <Input
                                type="number"
                                min="0"
                                max="366"
                                value={schedule.delayDays}
                                onChange={(e) => setSchedule({ ...schedule, delayDays: Number(e.target.value) })}
                            />
                        </label>
                    </div>
                    <RecurrenceRuleForm
                        initialOptions={schedule.rrule ? RRule.parseString(schedule.rrule) : null}
                        onSave={(opt) => setSchedule((s) => ({ ...s, rrule: opt ? RRule.optionsToString(opt).replace(/^RRULE:/, '') : '' }))}
                    />
                </>
            )}
            {!member && overrides.length > 0 && (
                <fieldset className="space-y-2 text-sm">
                    <legend className="mb-2 font-semibold">Move individual schedules to family payday</legend>
                    {overrides.map((person) => (
                        <label key={person.id} className="flex items-center gap-2">
                            <input
                                type="checkbox"
                                checked={inherit.includes(person.id)}
                                onChange={(e) => setKeep(e.target.checked ? keep.filter((id) => id !== person.id) : [...keep, person.id])}
                            />
                            {person.name}
                        </label>
                    ))}
                </fieldset>
            )}
            {gap ? (
                <p role="alert">Choose a start date on or before the effective date to avoid a gap.</p>
            ) : (
                cycles.length === 2 && (
                    <div className="space-y-2 rounded-lg bg-muted/60 p-4 text-sm">
                        <div className="grid grid-cols-[3fr_2fr] gap-2 font-semibold">
                            <span>Work covered</span>
                            <span>Ready to pay</span>
                        </div>
                        {cycles.map((c) => (
                            <div key={c.start} className="grid grid-cols-[3fr_2fr] gap-2 border-t pt-2">
                                <span>
                                    {label(c.start)} – {label(c.end)}
                                </span>
                                <span>{label(c.payableOn)}</span>
                            </div>
                        ))}
                        {preview.length > 0 && (
                            <div className="rounded-md border border-amber-400 p-2">
                                <strong>{member ? 'What this changes' : 'Review partial periods'}</strong>
                                <ul>{preview}</ul>
                            </div>
                        )}
                        <p className="text-muted-foreground">
                            Paid periods stay closed. A parent reviews corrections and partial periods before any money moves.
                        </p>
                    </div>
                )
            )}
            <Button
                disabled={
                    !connected ||
                    busy ||
                    gap ||
                    cycles.length !== 2 ||
                    !Number.isInteger(schedule.delayDays) ||
                    schedule.delayDays < 0 ||
                    schedule.delayDays > 366 ||
                    whyNot !== null
                }
                onClick={save}
                aria-describedby={whyNot ? 'payday-why-not' : undefined}
            >
                {busy ? 'Saving…' : member ? 'Save allowance' : 'Save family payday'}
            </Button>
            {!connected && <p className="text-sm text-muted-foreground">Connect to save changes.</p>}
            {whyNot && <WhyNot id="payday-why-not" reason={whyNot} className="justify-start sm:justify-start" />}
        </section>
    );
}
