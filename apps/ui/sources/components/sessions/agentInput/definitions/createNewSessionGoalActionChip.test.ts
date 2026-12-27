import { describe, expect, it } from 'vitest';

import { toGoalCommandPrompt } from './createNewSessionGoalActionChip';

describe('toGoalCommandPrompt', () => {
    it('keeps the typed draft as the goal objective and does not stack commands', () => {
        expect(toGoalCommandPrompt('')).toBe('/goal ');
        expect(toGoalCommandPrompt('ship the fork')).toBe('/goal ship the fork');
        expect(toGoalCommandPrompt('/goal ship the fork')).toBe('/goal ship the fork');
        expect(toGoalCommandPrompt('/goals list')).toBe('/goal /goals list');
    });
});
