import type { GradeType } from '../grades';
import type { Task } from './types';

// A task series' grade: the average of each graded task's latest grade, weighted by the tasks' weights where any
// has one.

export interface SeriesGrade {
    /** The weighted (or plain) average of the graded tasks, on the grade type's own scale. */
    average: number;
    /** How many tasks have a grade. */
    gradedCount: number;
    /** How many tasks could be graded: those that ask for a response. */
    totalGradable: number;
    /** The scale of the first graded task's grade, when it is one the family still has. */
    gradeType: GradeType | null;
}

const time = (value: string) => new Date(value || 0).getTime();

/**
 * Only a grade handed back for good counts: not one on a draft, and not a provisional one. Of a task's grades the
 * latest counts. Answers `null` for a series with nothing to grade.
 */
export function seriesGrade(tasks: readonly Task[], gradeTypes: readonly GradeType[]): SeriesGrade | null {
    const gradable = tasks.filter((task) => task.responseFields.length > 0);
    if (gradable.length === 0) return null;

    const typesById = new Map(gradeTypes.map((type) => [type.id, type]));
    const allWeightsZero = gradable.every((task) => !task.weight);
    let gradedCount = 0;
    let weightedSum = 0;
    let weightTotal = 0;
    let gradeType: GradeType | null = null;

    for (const task of gradable) {
        const graded = task.updates
            .filter((update) => !update.isDraft && !update.gradeIsProvisional && update.gradeNumericValue != null && update.gradeDisplayValue != null)
            .sort((left, right) => time(right.createdAt) - time(left.createdAt))[0];
        if (!graded || graded.gradeNumericValue == null) continue;

        gradedCount += 1;
        if (!gradeType && graded.gradeTypeId) gradeType = typesById.get(graded.gradeTypeId) ?? null;
        const weight = allWeightsZero ? 1 : task.weight || 1;
        weightedSum += graded.gradeNumericValue * weight;
        weightTotal += weight;
    }

    if (gradedCount === 0 || weightTotal === 0) return { average: 0, gradedCount: 0, totalGradable: gradable.length, gradeType };
    return { average: weightedSum / weightTotal, gradedCount, totalGradable: gradable.length, gradeType };
}
