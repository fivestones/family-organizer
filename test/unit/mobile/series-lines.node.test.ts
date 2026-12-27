import { describe, expect, it } from 'vitest';
import { addBelow, indent, moveDown, moveUp, remove } from '../../../mobile/src/powersync/more/task-series/lines';

type Line = { id: string; title: string; indentationLevel: number; isDayBreak: boolean };

// A series as words: two spaces for each level in, and `--` for a day break, with its name after it.
const read = (text: string): Line[] =>
    text.split('\n').map((line) => {
        const [, spaces, dash, id] = /^( *)(-- )?(.+)$/.exec(line)!;
        return { id: id!, title: '', indentationLevel: spaces!.length / 2, isDayBreak: Boolean(dash) };
    });
const write = (lines: Line[]) => lines.map(({ id, indentationLevel, isDayBreak }) => `${'  '.repeat(indentationLevel)}${isDayBreak ? '-- ' : ''}${id}`).join('\n');
const SERIES = 'one\n  a\n  b\ntwo\n-- break\nthree';

describe('the lines of a series', () => {
    it.each([
        ['a heading with what is under it, past a task', moveDown, 'one', 'two\none\n  a\n  b\n-- break\nthree'],
        ['a task past a heading and all under it', moveUp, 'two', 'two\none\n  a\n  b\n-- break\nthree'],
        ['a task past the one beside it', moveDown, 'a', 'one\n  b\n  a\ntwo\n-- break\nthree'],
        ['the last under a heading, under the next', moveDown, 'b', 'one\n  a\ntwo\n  b\n-- break\nthree'],
        ['the first under the first heading, to the top', moveUp, 'a', 'a\none\n  b\ntwo\n-- break\nthree'],
        ['a task into the next day', moveDown, 'two', 'one\n  a\n  b\n-- break\ntwo\nthree'],
        ['a task into the day before', moveUp, 'three', 'one\n  a\n  b\ntwo\nthree\n-- break'],
        ['a day break past one line at a time', moveUp, 'break', 'one\n  a\n  b\n  -- break\ntwo\nthree'],
        ['the first nowhere further up', moveUp, 'one', SERIES],
        ['the last nowhere further down', moveDown, 'three', SERIES],
    ])('moves %s', (_what, move, id, after) => {
        expect(write(move(read(SERIES), id))).toBe(after);
    });

    it('puts a task under the one above it with what is under it, no further than one level at a time', () => {
        const lines = read('zero\none\n  a');
        expect(write(indent(lines, 'one', 1))).toBe('zero\n  one\n    a');
        expect(indent(indent(lines, 'one', 1), 'one', 1).map((line: Line) => line.indentationLevel)).toEqual([0, 1, 2]);
        expect(indent(lines, 'zero', 1)).toBe(lines);
        expect(indent(lines, 'one', -1)).toBe(lines);
        expect(write(indent(lines, 'a', -1))).toBe('zero\none\na');
    });

    it('adds below everything under a task, as far in as it is', () => {
        expect(write(addBelow(read(SERIES), 'one', read('new')))).toBe('one\n  a\n  b\nnew\ntwo\n-- break\nthree');
        expect(write(addBelow(read(SERIES), 'a', read('new')))).toBe('one\n  a\n  new\n  b\ntwo\n-- break\nthree');
    });

    it('keeps what was under a heading when the heading goes', () => {
        expect(write(remove(read(SERIES), 'one'))).toBe('a\nb\ntwo\n-- break\nthree');
        expect(write(remove(read(SERIES), 'break'))).toBe('one\n  a\n  b\ntwo\nthree');
    });
});
