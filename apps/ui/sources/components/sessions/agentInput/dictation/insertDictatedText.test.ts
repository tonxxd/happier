import { describe, expect, it } from 'vitest';

import { insertDictatedText } from './insertDictatedText';

describe('insertDictatedText', () => {
    it.each([
        ['', 0, 0, 'Hello there.', 'Hello there.', 12],
        ['Fix', 3, 3, 'the login bug', 'Fix the login bug', 17],
        ['Fix now', 3, 3, 'the bug', 'Fix the bug now', 11],
        ['Fix  now', 4, 4, 'the bug', 'Fix the bug now', 11],
        ['Fix that.', 4, 8, 'the bug', 'Fix the bug.', 11],
    ])('puts words into %j at %i-%i', (text, start, end, spoken, expected, cursor) => {
        expect(insertDictatedText({ text, selection: { start, end } }, ` ${spoken} `)).toEqual({
            text: expected,
            selection: { start: cursor, end: cursor },
        });
    });
});
