import { describe, expect, it } from 'vitest';
import { seriesGrade, type GradeType, type Task, type TaskUpdate } from '@family-organizer/data';
import { aTask, anUpdate } from '../../utils/tasks';

// The same cases the old suite holds for a series' grade, over the data layer's own tasks and grade types.

const PERCENT: GradeType = { id: 'pct', name: 'Percentage', kind: 'number', lowValue: 0, highValue: 100, lowLabel: '0', highLabel: '100', steps: null, isDefault: true, sortOrder: 0 };

function task(id: string, overrides: { weight?: number | null; responseFields?: Task['responseFields']; updates?: TaskUpdate[] } = {}): Task {
    return aTask({
        id,
        sortOrder: 0,
        weight: overrides.weight ?? null,
        responseFields: overrides.responseFields ?? [{ id: `field-${id}`, taskId: id, type: 'rich_text', label: 'Answer', description: null, weight: 0, required: true, sortOrder: 0 }],
        updates: overrides.updates ?? [],
    });
}

const graded = (value: number, overrides: Partial<TaskUpdate> = {}) =>
    anUpdate({ gradeIsProvisional: false, gradeNumericValue: value, gradeDisplayValue: String(value), gradeTypeId: 'pct', createdAt: '2026-03-10T12:00:00.000Z', ...overrides });

describe('a series’ grade', () => {
    it('is nothing when no task asks for a response', () => {
        expect(seriesGrade([task('t1', { responseFields: [] })], [PERCENT])).toBeNull();
    });

    it('counts nothing graded when no update has a grade', () => {
        const result = seriesGrade([task('t1', { updates: [anUpdate({ toState: 'needs_review' })] })], [PERCENT]);
        expect(result).toMatchObject({ gradedCount: 0, totalGradable: 1 });
    });

    it('is the plain average when no task has a weight', () => {
        const result = seriesGrade([task('t1', { weight: 0, updates: [graded(80)] }), task('t2', { weight: 0, updates: [graded(90)] })], [PERCENT]);
        expect(result).toMatchObject({ average: 85, gradedCount: 2, totalGradable: 2, gradeType: PERCENT });
    });

    it('is weighted when tasks have weights', () => {
        const result = seriesGrade([task('t1', { weight: 2, updates: [graded(100)] }), task('t2', { weight: 1, updates: [graded(70)] })], [PERCENT]);
        // (100×2 + 70×1) / 3 = 90
        expect(result?.average).toBe(90);
    });

    it('takes a task’s latest grade', () => {
        const result = seriesGrade([task('t1', { updates: [graded(80, { createdAt: '2026-03-10T10:00:00.000Z' }), graded(95, { createdAt: '2026-03-10T11:00:00.000Z' })] })], [PERCENT]);
        expect(result?.average).toBe(95);
    });

    it('leaves ungraded tasks out of the average', () => {
        const result = seriesGrade([task('t1', { updates: [graded(80)] }), task('t2')], [PERCENT]);
        expect(result).toMatchObject({ average: 80, gradedCount: 1, totalGradable: 2 });
    });

    it('does not count a provisional grade', () => {
        expect(seriesGrade([task('t1', { updates: [graded(80, { gradeIsProvisional: true })] })], [PERCENT])?.gradedCount).toBe(0);
    });

    it('does not count a grade on a draft', () => {
        expect(seriesGrade([task('t1', { updates: [graded(80, { isDraft: true })] })], [PERCENT])?.gradedCount).toBe(0);
    });

    it('names the scale only while the family still has it', () => {
        expect(seriesGrade([task('t1', { updates: [graded(80)] })], [])?.gradeType).toBeNull();
    });
});
