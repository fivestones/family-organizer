import { describe, expect, it } from 'vitest';
import { isLastParentOnLogin, membersOnLogin, type FamilyMember } from '@family-organizer/data';

// Who the login screen and the names for checking off chores show.

const person = (id: string, role: 'parent' | 'child', showOnLogin = true) => ({ id, role, showOnLogin }) as FamilyMember;
const shown = (family: FamilyMember[]) => membersOnLogin(family).map((member) => member.id);

describe('who the login screen shows', () => {
    it('is everyone but those turned off, in the family’s order', () => {
        expect(shown([person('mairead', 'parent'), person('patrick', 'child'), person('baby', 'child', false), person('grace', 'child')])).toEqual(['mairead', 'patrick', 'grace']);
        expect(shown([])).toEqual([]);
    });

    it('is never without a parent: with every one turned off, every one is back', () => {
        expect(shown([person('patrick', 'child'), person('mairead', 'parent', false), person('sean', 'parent', false)])).toEqual(['patrick', 'mairead', 'sean']);
    });
});

describe('the last parent on the login screen', () => {
    it('is the one shown when no other is', () => {
        const family = [person('mairead', 'parent'), person('sean', 'parent', false), person('patrick', 'child')];
        expect(family.map((member) => isLastParentOnLogin(member.id, family))).toEqual([true, false, false]);
    });

    it('is nobody while two are shown', () => {
        const family = [person('mairead', 'parent'), person('sean', 'parent')];
        expect(family.some((member) => isLastParentOnLogin(member.id, family))).toBe(false);
    });
});
