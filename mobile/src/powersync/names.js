/** What a person is called: their name, with a number after it where two have the same one. */
export function memberName(members, id) {
  const person = members.find(member => member.id === id);
  if (!person) return 'Family member';
  const name = person.name?.trim() || 'Family member';
  const matches = members.filter(member => (member.name?.trim() || 'Family member') === name);
  return matches.length === 1 ? name : name + ' ' + (matches.indexOf(person) + 1);
}

/** Up to two letters, for a person with no photo. */
export function createInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words.slice(0, 2).map(word => word[0]?.toUpperCase() || '').join('');
}
