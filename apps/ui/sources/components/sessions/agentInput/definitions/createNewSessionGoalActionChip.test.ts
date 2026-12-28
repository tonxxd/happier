import { describe, expect, it, vi } from 'vitest';

import { createNewSessionGoalActionChip, toGoalCommandPrompt } from './createNewSessionGoalActionChip';

describe('toGoalCommandPrompt', () => {
    it('keeps the typed draft as the goal objective and does not stack commands', () => {
        expect(toGoalCommandPrompt('')).toBe('/goal ');
        expect(toGoalCommandPrompt('ship the fork')).toBe('/goal ship the fork');
        expect(toGoalCommandPrompt('/goal ship the fork')).toBe('/goal ship the fork');
        expect(toGoalCommandPrompt('/goals list')).toBe('/goal /goals list');
    });
});

describe('createNewSessionGoalActionChip', () => {
    it('writes the goal command from the plus menu and closes it, leaving the keyboard for the objective', () => {
        const setPrompt = vi.fn();
        const dismiss = vi.fn();
        const blurInput = vi.fn();
        const chip = createNewSessionGoalActionChip({ getPrompt: () => 'ship it', setPrompt });
        const action = chip.collapsedAction?.({ tint: '#000', dismiss, blurInput });
        if (!action || !('onPress' in action)) throw new Error('expected one menu entry');

        action.onPress?.();

        expect(setPrompt).toHaveBeenCalledWith('/goal ship it');
        expect(dismiss).toHaveBeenCalledTimes(1);
        expect(blurInput).not.toHaveBeenCalled();
    });
});
