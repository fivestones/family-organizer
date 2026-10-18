import type { TaskResponseField, TaskWorkflowState } from './types';

// Whether an update may be handed in as it stands, given the responses its task asks for.

export interface UpdateValidation {
    valid: boolean;
    /** Where the update goes instead of where it was asked to. */
    routedState?: TaskWorkflowState;
    message?: string;
    suggestion?: TaskWorkflowState;
}

const UNFILLED =
    'Required response fields are not filled. Consider submitting as "In progress" instead, or fill in the required responses to submit for review.';

/**
 * A task that asks for a required response cannot be finished, or handed in for review, without it; finished with
 * it, it goes for review rather than straight to done. A parent reviewing what was handed in may change its state
 * without filling anything in.
 */
export function validateUpdateSubmission(input: {
    toState: TaskWorkflowState;
    requiredFields: readonly Pick<TaskResponseField, 'id'>[];
    filledFieldIds: ReadonlySet<string>;
    isParentReviewingExistingSubmission?: boolean;
}): UpdateValidation {
    if (input.isParentReviewingExistingSubmission) return { valid: true };
    const unfilled = input.requiredFields.filter((field) => !input.filledFieldIds.has(field.id));
    if (input.toState === 'done' && input.requiredFields.length > 0) {
        if (unfilled.length > 0) return { valid: false, suggestion: 'in_progress', message: UNFILLED };
        return {
            valid: true,
            routedState: 'needs_review',
            message: 'This update includes a required response and will be submitted with "Needs review" status instead of "Done" status.',
        };
    }
    if (input.toState === 'needs_review' && unfilled.length > 0) return { valid: false, suggestion: 'in_progress', message: UNFILLED };
    return { valid: true };
}
