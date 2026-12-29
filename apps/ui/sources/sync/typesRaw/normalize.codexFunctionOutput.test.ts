import { describe, expect, it } from 'vitest';
import { normalizeRawMessage } from './normalize';

describe('Codex function output normalization', () => {
    function normalizeOutput(output: unknown) {
        const raw: any = {
            role: 'agent',
            content: { type: 'codex', data: { type: 'tool-call-result', callId: 'synthetic-call', id: 'synthetic-result', output } },
            meta: { source: 'cli' },
        };
        return normalizeRawMessage('synthetic-message', null, 1000, raw);
    }

    it('renders text-only Codex content as text', () => {
        const result = normalizeOutput([{ type: 'input_text', text: 'hello ' }, { type: 'input_text', text: 'world' }]);
        expect((result as any).content[0].content).toBe('hello world');
    });

    it('does not discard non-text content in a mixed output', () => {
        const mixed = [{ type: 'input_text', text: 'hello' }, { type: 'input_image', image_url: 'synthetic-image' }];
        const result = normalizeOutput(mixed);
        expect(JSON.parse((result as any).content[0].content)).toEqual(mixed);
    });
});
