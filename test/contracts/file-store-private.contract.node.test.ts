import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPOSE_FILES = ['docker-compose.yml', 'docker-compose.staging.yml'];

/** The access each `mc anonymous set <access> <bucket>` in a compose file gives to people who have not logged in. */
function anonymousAccess(source: string): string[] {
    const commands = source.split('\n').filter((line) => !line.trim().startsWith('#'));
    return commands.flatMap((line) => Array.from(line.matchAll(/\bmc\s+(?:anonymous|policy)\s+set(?:-json)?\s+(\S+)/g), (match) => match[1]));
}

describe('the file store', () => {
    it.each(COMPOSE_FILES)('is never opened to people without a login by %s', (file) => {
        const source = readFileSync(path.join(process.cwd(), file), 'utf8');
        expect(anonymousAccess(source).filter((access) => access !== 'none')).toEqual([]);
    });

    it('is made private by docker-compose.yml, which closes a bucket an earlier version opened', () => {
        const source = readFileSync(path.join(process.cwd(), 'docker-compose.yml'), 'utf8');
        expect(anonymousAccess(source)).toEqual(['none']);
    });

    it('would be caught if a compose file opened it', () => {
        expect(anonymousAccess('      /usr/bin/mc anonymous set download myminio/family-organizer;')).toEqual(['download']);
    });
});
