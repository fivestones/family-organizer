import { useState } from 'react';
import { assigneesOn, membersOnLogin } from '../lib/data';
import { useSession } from './session';

/** Whose day a screen shows: whoever was chosen on it, or else whoever is logged in or picked to check off chores. */
export function useViewedMember() {
  const { family, marker, member } = useSession();
  const [chosenId, choose] = useState('');
  return [family.find((person) => person.id === chosenId) || member || marker || membersOnLogin(family)[0] || family[0] || null, choose];
}

/** Whose day can be chosen: whoever is on the login screen, anyone else with a chore that day, and whoever is showing. */
export function membersToView(family, chores, date, viewedId) {
  const listed = new Set(membersOnLogin(family).map((person) => person.id)).add(viewedId);
  for (const chore of chores) for (const memberId of assigneesOn(chore, date)) listed.add(memberId);
  return family.filter((person) => listed.has(person.id));
}
