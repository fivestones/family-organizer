import type { FamilyMember } from '@/lib/data';

// The Family view a person at a time: each one's jobs still to do, in the day's order, with the done ones put away.

export interface PersonGroup<T> {
    /** `null` for the jobs up for grabs, which are nobody's until someone does one. */
    member: FamilyMember | null;
    open: T[];
    done: T[];
}

interface Day<T> {
    /** Whose turn a job is, in the day's order of jobs. */
    assignees: (job: T) => readonly string[];
    isUpForGrabs: (job: T) => boolean;
    /** Whether these people have done all of a job that is theirs to do. */
    isDone: (job: T, people: readonly string[]) => boolean;
}

/**
 * Everyone with a job, in the family's order, then what is up for grabs. A shared job is under each of its people.
 * Whoever is picked to check off chores has theirs first.
 */
export function groupByPerson<T>(jobs: readonly T[], family: readonly FamilyMember[], day: Day<T>, firstId?: string | null): PersonGroup<T>[] {
    const own = jobs.filter((job) => !day.isUpForGrabs(job));
    const split = (member: FamilyMember | null, theirs: readonly T[]): PersonGroup<T> => {
        const finished = (job: T) => day.isDone(job, member ? [member.id] : day.assignees(job));
        return { member, open: theirs.filter((job) => !finished(job)), done: theirs.filter(finished) };
    };
    const inOrder = [...family.filter((member) => member.id === firstId), ...family.filter((member) => member.id !== firstId)];
    return [...inOrder.map((member) => split(member, own.filter((job) => day.assignees(job).includes(member.id)))), split(null, jobs.filter(day.isUpForGrabs))].filter(
        (group) => group.open.length + group.done.length > 0
    );
}
