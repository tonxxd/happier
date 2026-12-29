import { describe, expect, it, vi } from 'vitest';
import type { Settings } from '@/sync/domains/settings/settings';

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});

describe('profile Codex home sources', () => {
    it('offers only unambiguous literal homes and retains the selected home in the link', async () => {
        const { resolveCodexBrowseSourceOptions } = await import('@/agents/providers/codex/directSessions/resolveCodexBrowseSourceOptions');
        const { resolveCodexLinkEnsureRequestExtras } = await import('@/agents/providers/codex/directSessions/resolveCodexLinkEnsureRequestExtras');
        const profiles = [
            { id: 'vps', name: 'Remote Codex', environmentVariables: [{ name: 'CODEX_HOME', value: '/home/dev/.codex-remote' }] },
            { id: 'relative', name: 'Relative', environmentVariables: [{ name: 'CODEX_HOME', value: '~/.codex' }] },
            { id: 'expanded', name: 'Expanded', environmentVariables: [{ name: 'CODEX_HOME', value: '$HOME/.codex' }] },
            { id: 'secret', name: 'Secret', environmentVariables: [{ name: 'CODEX_HOME', value: '/private', isSecret: true }] },
            { id: 'duplicate', name: 'Duplicate', environmentVariables: [{ name: 'CODEX_HOME', value: '/a' }, { name: 'CODEX_HOME', value: '/b' }] },
        ] as unknown as Settings['profiles'];
        const options = resolveCodexBrowseSourceOptions({
            profile: null,
            settings: { connectedServicesProfileLabelByKey: {}, profiles },
        });
        expect(options.map((option) => option.key)).toEqual(['codex:user', 'codex:profile-home:vps']);
        const source = options[1].source;
        expect(source).toEqual({ kind: 'codexHome', home: 'user', homePath: '/home/dev/.codex-remote' });
        if (source.kind !== 'codexHome') throw new Error('expected Codex source');
        expect(resolveCodexLinkEnsureRequestExtras({
            source, candidate: { details: { source } },
        }).source).toEqual(source);
    });
});
