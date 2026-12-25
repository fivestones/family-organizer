import { describe, expect, it } from 'vitest';
import { describeOperations } from '@family-organizer/data/session/journal';

describe('a change in words', () => {
    it.each([
        ['what the family’s history says of it', [['update', 'choreCompletions', 'a', { completed: true }], ['update', 'historyEvents', 'b', { summary: 'Completed "Dishes"' }]], 'Completed "Dishes"'],
        ['several, by the first', [['update', 'historyEvents', 'a', { summary: 'One' }], ['update', 'historyEvents', 'b', { summary: 'Two' }]], 'One, and 1 more'],
        ['a thing and its name', [['link', 'chores', 'a', {}], ['create', 'calendarItems', 'b', { title: ' Dentist ' }]], 'Added a calendar event “Dentist”'],
        ['what was deleted', [['delete', 'tasks', 'a']], 'Deleted a task'],
        ['a PIN by nothing but whose thing it is', [['update', 'familyMembers', 'a', { pinHash: 'secret', pin: '2468' }]], 'Changed a family member'],
        ['something it has no word for', [['update', 'somethingNew', 'a', { note: 'private' }]], 'Changed something'],
        ['only links', [['link', 'chores', 'a', { assignees: 'b' }]], 'Changed a chore'],
        ['nothing', [], 'A change'],
    ])('is %s', (_, operations, words) => {
        expect(describeOperations(operations as never)).toBe(words);
    });
});
