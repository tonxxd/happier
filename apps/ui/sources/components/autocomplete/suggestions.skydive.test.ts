import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    sessions: {} as Record<string, { id: string; active?: boolean; metadata?: Record<string, unknown> }>,
    machines: {} as Record<string, { id: string; metadata?: Record<string, unknown> }>,
    sessionListViewDataByServerId: {} as Record<string, unknown>,
    artifacts: {} as Record<string, unknown>,
    getProjectForSession: vi.fn(),
    applySessions: vi.fn(),
    updateArtifact: vi.fn(),
}));

vi.mock('@/log', () => ({ log: { log: vi.fn() } }));

vi.mock('@/sync/domains/state/storage', async () => {
    const { installStorageModuleStub } = await import('@/dev/testkit/mocks/storage');
    return installStorageModuleStub({
        storage: { getState: () => state },
    })();
});

vi.mock('@/sync/domains/input/suggestionFile', () => ({ searchFiles: vi.fn(async () => []) }));
vi.mock('@/sync/domains/input/suggestionCommands', () => ({ searchCommands: vi.fn(async () => []) }));
vi.mock('@/sync/ops/sessionCatalogs', () => ({ ensureSessionSuggestionCatalogs: vi.fn(async () => undefined) }));

function seed(metadata: Record<string, unknown>, platform = 'darwin') {
    state.sessions = {
        s1: { id: 's1', active: true, metadata },
    };
    state.machines = {
        'machine-a': { id: 'machine-a', metadata: { platform } },
    };
}

describe('Skydive composer suggestion', () => {
    beforeEach(() => {
        seed({ path: '/repo', os: 'darwin', machineId: 'machine-a', flavor: 'codex' });
    });

    it('offers @SkyDive for a macOS GPT session and round-trips the token', async () => {
        const { getSuggestions } = await import('./suggestions');
        const { parseComposerSuggestionQuery: parse } = await import('./composerSuggestionGrammar');
        const suggestions = await getSuggestions('s1', '@sky', {
            kinds: ['file', 'vendorPlugin', 'skydive', 'session', 'skill', 'slashCommand'],
        });

        expect(suggestions).toEqual([expect.objectContaining({
            kind: 'skydive',
            key: 'skydive',
            text: '@SkyDive',
            label: 'SkyDive',
        })]);
        expect(parse(suggestions[0]!.text)).toEqual({ trigger: '@', query: 'SkyDive' });
    });

    it('offers @SkyDive on a bare @ query', async () => {
        const { getSuggestions } = await import('./suggestions');
        const suggestions = await getSuggestions('s1', '@', { kinds: ['skydive'] });

        expect(suggestions).toHaveLength(1);
    });

    it('does not offer @SkyDive for a Claude session or a Linux machine', async () => {
        const { getSuggestions } = await import('./suggestions');

        seed({ path: '/repo', os: 'darwin', machineId: 'machine-a', flavor: 'claude' });
        expect(await getSuggestions('s1', '@sky', { kinds: ['skydive'] })).toHaveLength(0);

        seed({ path: '/repo', os: 'linux', machineId: 'machine-a', flavor: 'codex' }, 'linux');
        expect(await getSuggestions('s1', '@sky', { kinds: ['skydive'] })).toHaveLength(0);
    });

    it('offers @SkyDive for a new macOS GPT launch before a session exists', async () => {
        const { getSuggestions } = await import('./suggestions');
        const suggestions = await getSuggestions(null, '@sky', {
            kinds: ['skydive'],
            platformOs: 'darwin',
            agentId: 'codex',
        });

        expect(suggestions).toHaveLength(1);
        expect(await getSuggestions(null, '@sky', {
            kinds: ['skydive'],
            platformOs: 'darwin',
            agentId: 'claude',
        })).toHaveLength(0);
    });
});
