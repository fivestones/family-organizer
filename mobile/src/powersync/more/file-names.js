// What a stored file is called. Its key has the name it was uploaded with, after what keeps it apart from others.

const UNIQUE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** What a file is called, and what kind of upload it was, from its key. A photo of someone is stored at several sizes. */
export function describeFile(key) {
  const parts = key.split('/');
  const last = parts.at(-1);
  if (parts[0] === 'profile-photo' || parts[0] === 'family-photo') {
    return { name: `${parts[0] === 'profile-photo' ? 'Profile photo' : 'Family photo'}, ${last.replace(/\.\w+$/, '')} px`, isPhoto: true };
  }
  const named = last.split(UNIQUE).at(-1).replace(/^-+/, '');
  return { name: named || last, isPhoto: false };
}

export function sizeInWords(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = Number(bytes) || 0;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
