import type { FamilyMember } from './types';

// Who the login screen and the names for checking off chores show.

type Shown = Pick<FamilyMember, 'id' | 'role' | 'showOnLogin'>;

/**
 * Those who log in and check off chores, in the order given, which is the family's own. If no parent is left among
 * them, because the last one shown has gone or two parents each turned the other off, every parent is: someone has to
 * be able to log in to put it right.
 */
export function membersOnLogin<Member extends Shown>(family: readonly Member[]): Member[] {
    const hasParent = family.some((member) => member.role === 'parent' && member.showOnLogin);
    return family.filter((member) => member.showOnLogin || (!hasParent && member.role === 'parent'));
}

/** Whether this is the family's only parent, who can be neither removed nor made a child. */
export function isOnlyParent(memberId: string, family: readonly Pick<FamilyMember, 'id' | 'role'>[]): boolean {
    const parents = family.filter((member) => member.role === 'parent');
    return parents.length === 1 && parents[0]!.id === memberId;
}

/** Whether this is the one parent the login screen shows, who cannot be turned off. */
export function isLastParentOnLogin(memberId: string, family: readonly Shown[]): boolean {
    const parents = membersOnLogin(family).filter((member) => member.role === 'parent');
    return parents.length === 1 && parents[0]!.id === memberId;
}
