/** Several words or names as one says them: "Eli", "Eli and Fay", "Eli, Fay and Gus". */
export const listed = (words: readonly string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
