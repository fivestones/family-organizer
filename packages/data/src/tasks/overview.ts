import { dayKey, lastOccurrence } from '../chores/occurrences';
import type { Chore, Day } from '../chores/types';
import { choreStart, repeats } from '../chores/versions';
import type { FamilyMember } from '../family/types';
import type { GradeType } from '../grades';
import { seriesGrade, type SeriesGrade } from './grades';
import { isActionableTask, isTaskDone } from './progress';
import { countCompletedTaskDayBlocks, countTaskDayBlocks, seriesStanding, type ScheduleDrift } from './schedule';
import { isPulledForward } from './scheduler';
import type { SeriesWithTasks, Task, TaskSeries } from './types';

// Every task series as a parent looks after them: whose each is, how far along, how it stands against its days, and
// whether it is being set up, waiting, under way or finished with.

/** `draft` until it has both a person and a chore; `pending` until its day comes, or what it waits for is done. */
export type SeriesStatus = 'draft' | 'pending' | 'in_progress' | 'archived';

export interface SeriesOverview {
    series: TaskSeries;
    tasks: readonly Task[];
    member: FamilyMember | null;
    chore: Chore | null;
    status: SeriesStatus;
    totalTasks: number;
    completedTasks: number;
    /** Its sittings: the days its tasks are divided into. */
    totalBlocks: number;
    completedBlocks: number;
    drift: ScheduleDrift;
    /** The day its last sitting now falls on, when it has one. */
    projectedEnd: Day | null;
    /** How many sittings are brought forward to today. */
    pullForwardCount: number;
    grade: SeriesGrade | null;
}

interface OverviewSources {
    chores: readonly Chore[];
    members: readonly FamilyMember[];
    gradeTypes: readonly GradeType[];
    /** The family's. */
    today: Day;
}

/** What says a series' status: its own facts, apart from the series it waits for. */
interface Standing {
    isDraft: boolean;
    isFinished: boolean;
    startsOn: Day | null;
    /** Its chore's last day, or else the day it is meant to end; `null` when it goes on without one. */
    lastDay: Day | null;
    waitsFor: string | null;
}

/** Each series' status. Series that wait for one another in a ring do not hold each other up. */
function statusesOf(standings: ReadonlyMap<string, Standing>, today: Day): ReadonlyMap<string, SeriesStatus> {
    const statuses = new Map<string, SeriesStatus>();
    const visiting: string[] = [];
    const inRing = new Set<string>();

    const statusOf = (id: string): SeriesStatus => {
        const known = statuses.get(id);
        if (known) return known;
        const standing = standings.get(id);
        if (!standing) return 'draft';
        if (visiting.includes(id)) {
            // Everyone in the ring ignores what it waits for, so that the answer does not depend on where it began.
            visiting.slice(visiting.indexOf(id)).forEach((each) => inRing.add(each));
            return 'archived';
        }

        visiting.push(id);
        const { isDraft, isFinished, startsOn, lastDay, waitsFor } = standing;
        const isHeldUp = !isDraft && waitsFor !== null && statusOf(waitsFor) !== 'archived' && !inRing.has(id);
        visiting.pop();

        const status: SeriesStatus = isDraft
            ? 'draft'
            : isFinished
              ? // Done, but kept in view while its chore still has days to come.
                !lastDay || lastDay < today
                  ? 'archived'
                  : 'in_progress'
              : isHeldUp || (startsOn !== null && startsOn > today)
                ? 'pending'
                : 'in_progress';
        statuses.set(id, status);
        return status;
    };

    Array.from(standings.keys()).forEach(statusOf);
    return statuses;
}

/** Every series, the last changed first. */
export function seriesOverviews(entries: readonly SeriesWithTasks[], { chores, members, gradeTypes, today }: OverviewSources): SeriesOverview[] {
    const choresById = new Map(chores.map((chore) => [chore.id, chore]));
    const membersById = new Map(members.map((member) => [member.id, member]));
    const found = entries.map(({ series, tasks }) => {
        const doable = tasks.filter((task) => isActionableTask(task, tasks));
        return {
            series,
            tasks,
            member: (series.familyMemberId && membersById.get(series.familyMemberId)) || null,
            chore: (series.choreId && choresById.get(series.choreId)) || null,
            totalTasks: doable.length,
            completedTasks: doable.filter(isTaskDone).length,
        };
    });

    const standings = new Map(
        found.map(({ series, member, chore, totalTasks, completedTasks }): [string, Standing] => {
            const last = chore && repeats(chore) ? lastOccurrence(chore) : null;
            return [
                series.id,
                {
                    isDraft: !member || !chore,
                    isFinished: totalTasks > 0 && completedTasks === totalTasks,
                    startsOn: series.startDate ?? (chore ? choreStart(chore) : null),
                    lastDay: last ? dayKey(last) : series.targetEndDate,
                    waitsFor: series.dependsOnSeriesId ?? null,
                },
            ];
        })
    );
    const statuses = statusesOf(standings, today);
    const changedAt = ({ series }: { series: TaskSeries }) => (series.updatedAt ? new Date(series.updatedAt).getTime() : 0);

    return found
        .sort((one, other) => changedAt(other) - changedAt(one))
        .map((entry) => {
            const { series, tasks, chore } = entry;
            const standing = chore ? seriesStanding(series, chore, tasks, today) : null;
            return {
                ...entry,
                status: statuses.get(series.id)!,
                totalBlocks: countTaskDayBlocks(tasks),
                completedBlocks: countCompletedTaskDayBlocks(tasks),
                drift: standing?.drift ?? { status: 'on_target', days: 0, label: 'On target' },
                projectedEnd: standing?.projectedEnd ?? null,
                pullForwardCount: isPulledForward(series, today) ? series.pullForwardCount : 0,
                grade: seriesGrade(tasks, gradeTypes),
            };
        });
}
