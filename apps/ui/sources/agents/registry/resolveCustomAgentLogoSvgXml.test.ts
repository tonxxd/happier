import { describe, expect, it } from 'vitest';

import { resolveCustomAgentLogoSvgXml } from './providerLogoSvgXml';

const theme = { colors: { text: { primary: '#123456' } } } as any;

describe('resolveCustomAgentLogoSvgXml', () => {
    it('uses the DeepSeek mark, in the theme color, for a custom agent named after it', () => {
        expect(resolveCustomAgentLogoSvgXml('My DeepSeek agent', theme)).toContain('fill="#123456"');
    });

    it('leaves other names on the generic mark', () => {
        expect(resolveCustomAgentLogoSvgXml('My agent', theme)).toBeNull();
        expect(resolveCustomAgentLogoSvgXml(null, theme)).toBeNull();
    });
});
