import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OpenSessionForkStrategyModalParams } from './openSessionForkStrategyModal';

/**
 * Source-context continuation — Configure new Session — is this program's
 * capability, not the pre-existing same-engine fork. It therefore consults the
 * same `sessions.agentSwitching` decision the in-Session picker does, resolved
 * once beside Native and Replay by the availability owner.
 *
 * Native and Replay are deliberately untouched: they are the fork product that
 * predates this feature, and gating them would remove working functionality.
 * What this flow must never do is refuse to open: a route the user cannot take
 * is explained by the modal, not by the absence of an affordance.
 */

const openedModals: OpenSessionForkStrategyModalParams[] = [];

vi.mock('./openSessionForkStrategyModal', () => ({
    openSessionForkStrategyModal: (params: OpenSessionForkStrategyModalParams) => {
        openedModals.push(params);
        return 'modal-1';
    },
}));

const sessionsRef = { current: {} as Record<string, unknown> };
const poolsRef = { current: [] as unknown[] };
vi.mock('@/sync/domains/state/storage', () => ({
    storage: { getState: () => ({ sessions: sessionsRef.current, profile: { connectedServicesV2: poolsRef.current }, settings: {
        connectedServicesProfileLabelByKey: {}, connectedServicesDefaultProfileByServiceId: {},
    } }) },
}));

import { openSessionForkStrategyFlow } from './openSessionForkStrategyFlow';

const SESSION_ID = 'session-1';

const FORK_SOURCE = {
    metadata: { flavor: 'claude', machineId: 'machine-1', path: '/repo' },
    metadataLayoutVersion: 1,
    ownerMetadataView: null,
    serverId: 'server-1',
} as never;

function openFlow(agentSwitchingEnabled: boolean, replayEnabled = true) {
    const navigateToNewSession = vi.fn();
    const modalId = openSessionForkStrategyFlow({
        sessionId: SESSION_ID,
        forkSupportSource: FORK_SOURCE,
        serverId: 'server-1',
        machineId: 'machine-1',
        forkPoint: { type: 'latest' },
        settings: null,
        replayEnabled,
        executionRunsEnabled: false,
        agentSwitchingEnabled,
        navigateToSession: vi.fn(),
        navigateToNewSession,
    });
    return { modalId, navigateToNewSession, opened: openedModals.at(-1) ?? null };
}

beforeEach(() => {
    openedModals.length = 0;
    poolsRef.current = [];
    sessionsRef.current = {};
});

describe('openSessionForkStrategyFlow source-context gate', () => {
    it('does not offer source-context continuation when the feature is disabled', () => {
        const { modalId, opened } = openFlow(false);

        expect(modalId).toBe('modal-1');
        expect(opened?.configureNewSession).toBeNull();
        // The pre-existing same-engine fork stays exactly as available as it was.
        expect(opened?.availability.replay).toBe(true);
    });

    it('offers source-context continuation when the feature is enabled', () => {
        const { opened } = openFlow(true);

        expect(typeof opened?.configureNewSession).toBe('function');
        expect(opened?.availability.replay).toBe(true);
    });

    it('addresses the configured new Session with a fresh UUID', () => {
        sessionsRef.current[SESSION_ID] = FORK_SOURCE;
        const { opened, navigateToNewSession } = openFlow(true);

        opened?.configureNewSession?.();

        expect(navigateToNewSession).toHaveBeenCalledWith(expect.objectContaining({
            pathname: '/new',
            params: expect.objectContaining({
                draftId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
            }),
        }));
    });

    it('still opens for a Claude Session with Replay off, carrying the reason Native is closed', () => {
        // The shipped narrowing returned null here, so the header item, the info
        // row and the message button all deleted themselves and the user could
        // not reach any fork surface at all.
        const { modalId, opened } = openFlow(true, false);

        expect(modalId).toBe('modal-1');
        expect(opened?.availability).toEqual({
            native: false,
            replay: false,
            configure: true,
            nativeUnavailableReason: 'agent_unsupported',
        });
        expect(typeof opened?.configureNewSession).toBe('function');
    });

    it('goes straight to New Session when the source runs under a profile a direct fork would drop', () => {
        sessionsRef.current[SESSION_ID] = {
            ...(FORK_SOURCE as Record<string, unknown>),
            metadata: { flavor: 'codex', machineId: 'machine-1', path: '/repo', profileId: 'proxy' },
        };

        const { modalId, navigateToNewSession, opened } = openFlow(true);
        expect(opened).toBeNull();
        expect(modalId).toBeNull();
        expect(navigateToNewSession).toHaveBeenCalledTimes(1);

        // Without New Session continuation the direct routes are still better than none.
        expect(openFlow(false).modalId).toBe('modal-1');
    });

    it('goes straight to New Session when the source never had the account a new session would get', () => {
        poolsRef.current = [{
            serviceId: 'claude-subscription',
            profiles: [{ profileId: 'one', status: 'connected', kind: 'oauth' }],
            groups: [{ groupId: 'main', displayName: 'Main', activeProfileId: 'one', memberProfileIds: ['one'], generation: 1 }],
        }];
        const metadata = { flavor: 'claude', machineId: 'machine-1', path: '/repo' };
        sessionsRef.current[SESSION_ID] = { ...(FORK_SOURCE as Record<string, unknown>), metadata };
        expect(openFlow(true).navigateToNewSession).toHaveBeenCalledTimes(1);

        sessionsRef.current[SESSION_ID] = {
            ...(FORK_SOURCE as Record<string, unknown>),
            metadata: { ...metadata, connectedServices: { v: 1, bindingsByServiceId: { 'claude-subscription': { source: 'native' } } } },
        };
        expect(openFlow(true).modalId).toBe('modal-1');
    });

    it('opens nothing only when no route exists at all', () => {
        const { modalId, opened } = openFlow(false, false);

        expect(modalId).toBeNull();
        expect(opened).toBeNull();
    });
});
