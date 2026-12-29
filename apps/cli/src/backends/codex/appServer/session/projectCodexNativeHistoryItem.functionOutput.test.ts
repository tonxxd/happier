import { describe, expect, it } from 'vitest';
import { projectCodexNativeHistoryItem } from './projectCodexNativeHistoryItem';

describe('native function output projection', () => {
    it.each([{ output: 'synthetic output' }, { output: [{ type: 'input_text', text: 'synthetic output' }] }])('retains output without fabricating call arguments', ({ output }) => {
        const item = { type: 'functionCallOutput', id: 'output-1', name: 'notify', namespace: 'agent', kind: 'delegation', isSteer: false, output };
        expect(projectCodexNativeHistoryItem(item)).toEqual([
            { type: 'tool-call', callId: 'output-1', name: 'CodexFunctionOutput', input: { name: 'notify', namespace: 'agent', kind: 'delegation', isSteer: false } },
            { type: 'tool-result', callId: 'output-1', output },
        ]);
    });
    it('rejects malformed outputs rather than silently dropping them', () => {
        expect(() => projectCodexNativeHistoryItem({ type: 'functionCallOutput', id: 'output-1', name: 'notify', output: null })).toThrow();
    });
});
