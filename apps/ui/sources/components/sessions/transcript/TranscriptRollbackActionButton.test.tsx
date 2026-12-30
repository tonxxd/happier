import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderScreen, standardCleanup } from '@/dev/testkit';
import {
    getTranscriptModalMockRef,
    installTranscriptCommonModuleMocks,
    resetTranscriptCommonModuleMockState,
} from './transcriptTestHelpers';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const executeSpy = vi.fn();
const writeExistingSessionDraftSpy = vi.fn();
const getSessionDraftSnapshotSpy = vi.fn((..._args: unknown[]): unknown => null);
const flushSessionDraftSpy = vi.fn(async () => ({ status: 'clean' as const }));
const createDefaultActionExecutorSpy = vi.fn((_: unknown) => ({
    execute: (actionId: unknown, input: unknown, ctx: unknown) => executeSpy(actionId, input, ctx),
}));

installTranscriptCommonModuleMocks({
    storage: async (importOriginal) => {
        const { createStorageModuleMock, createStorageStoreMock } = await import('@/dev/testkit/mocks/storage');
        return createStorageModuleMock({
            importOriginal,
            overrides: {
                storage: createStorageStoreMock({}),
                useActiveServerAccountScope: () => ({ serverId: 'server:session-1', accountId: 'account-1' }),
            },
        });
    },
});
vi.mock('@/sync/ops/sessionDrafts/sessionDraftRepository', () => ({
    writeExistingSessionDraft: writeExistingSessionDraftSpy,
    getSessionDraftSnapshot: getSessionDraftSnapshotSpy,
    flushSessionDraft: flushSessionDraftSpy,
}));
resetTranscriptCommonModuleMockState();

vi.mock('@/sync/ops/actions/defaultActionExecutor', () => ({
    createDefaultActionExecutor: (opts?: unknown) => createDefaultActionExecutorSpy(opts),
}));

vi.mock('@/sync/runtime/orchestration/serverScopedRpc/resolveServerIdForSessionIdFromLocalCache', () => ({
    resolveServerIdForSessionIdFromLocalCache: (sessionId: string) => `server:${sessionId}`,
}));

describe('TranscriptRollbackActionButton', () => {
    afterEach(() => {
        standardCleanup();
    });

    beforeEach(() => {
        executeSpy.mockReset();
        writeExistingSessionDraftSpy.mockReset();
        flushSessionDraftSpy.mockClear();
        createDefaultActionExecutorSpy.mockClear();
        getSessionDraftSnapshotSpy.mockReset();
        getTranscriptModalMockRef().current?.spies.alert?.mockReset();
        getTranscriptModalMockRef().current?.spies.confirm?.mockReset().mockResolvedValue(true);
    });

    it('executes the latest-turn rollback action for the session', async () => {
        executeSpy.mockResolvedValueOnce({ ok: true, result: { ok: true } });

        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        const screen = await renderScreen(
            <TranscriptRollbackActionButton
                sessionId="session-1"
                testID="rollback-action"
            />,
        );
        await screen.pressByTestIdAsync('rollback-action');

        expect(executeSpy).toHaveBeenCalledWith(
            'session.rollback',
            {
                sessionId: 'session-1',
                target: { type: 'latest_turn' },
            },
            {
                defaultSessionId: 'session-1',
                surface: 'ui_button',
            },
        );
        expect(getTranscriptModalMockRef().current).not.toBeNull();
        expect(getTranscriptModalMockRef().current.spies.alert).not.toHaveBeenCalled();
        expect(screen.findByTestId('rollback-action')?.props.accessibilityLabel).toBe('session.rollback.latestTurnA11y');
        expect(createDefaultActionExecutorSpy).toHaveBeenCalledWith(expect.objectContaining({
            resolveServerIdForSessionId: expect.any(Function),
        }));
        await screen.unmount();
    }, 120000);

    it('alerts when the underlying rollback RPC result is not ok', async () => {
        executeSpy.mockResolvedValueOnce({ ok: true, result: { ok: false, errorMessage: 'nope' } });

        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        const screen = await renderScreen(
            <TranscriptRollbackActionButton
                sessionId="session-1"
                testID="rollback-action"
                target={{ type: 'before_user_message', userMessageSeq: 7 }}
                restoredDraftText="do not restore"
            />,
        );
        await screen.pressByTestIdAsync('rollback-action');

        expect(getTranscriptModalMockRef().current).not.toBeNull();
        expect(getTranscriptModalMockRef().current.spies.alert).toHaveBeenCalledWith('common.error', 'nope');
        expect(writeExistingSessionDraftSpy).not.toHaveBeenCalled();
        await screen.unmount();
    });

    it('prefills the session draft after rollback-to-point succeeds', async () => {
        executeSpy.mockResolvedValueOnce({ ok: true, result: { ok: true } });

        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        const screen = await renderScreen(
            <TranscriptRollbackActionButton
                sessionId="session-1"
                testID="rollback-action"
                target={{ type: 'before_user_message', userMessageSeq: 7 }}
                restoredDraftText="edit this prompt"
            />,
        );
        expect(screen.findByTestId('rollback-action')?.props.accessibilityLabel).toBe('session.rollback.beforeUserMessageA11y');
        await screen.pressByTestIdAsync('rollback-action');

        expect(executeSpy).toHaveBeenCalledWith(
            'session.rollback',
            {
                sessionId: 'session-1',
                target: { type: 'before_user_message', userMessageSeq: 7 },
            },
            {
                defaultSessionId: 'session-1',
                surface: 'ui_button',
            },
        );
        expect(writeExistingSessionDraftSpy).toHaveBeenCalledWith({
            scope: { serverId: 'server:session-1', accountId: 'account-1' },
            sessionId: 'session-1',
            patch: { text: 'edit this prompt' },
            materializationIntent: 'seeded',
        });
        expect(flushSessionDraftSpy).toHaveBeenCalledWith({
            scope: { serverId: 'server:session-1', accountId: 'account-1' },
            address: { kind: 'session', sessionId: 'session-1' },
        });
        await screen.unmount();
    });

    it('changes nothing when the user does not confirm', async () => {
        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        getTranscriptModalMockRef().current.spies.confirm.mockResolvedValue(false);
        const screen = await renderScreen(
            <TranscriptRollbackActionButton sessionId="session-1" testID="rollback-action" target={{ type: 'before_user_message', userMessageSeq: 7 }} restoredDraftText="edit" />,
        );
        await screen.pressByTestIdAsync('rollback-action');

        expect(executeSpy).not.toHaveBeenCalled();
        expect(writeExistingSessionDraftSpy).not.toHaveBeenCalled();
        await screen.unmount();
    });

    it('keeps what was already being typed below the restored message', async () => {
        executeSpy.mockResolvedValueOnce({ ok: true, result: { ok: true } });
        getSessionDraftSnapshotSpy.mockReturnValue({ document: { composer: { text: { value: 'half a thought' } } } });
        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        const screen = await renderScreen(
            <TranscriptRollbackActionButton sessionId="session-1" testID="rollback-action" target={{ type: 'before_user_message', userMessageSeq: 7 }} restoredDraftText="edit" />,
        );
        await screen.pressByTestIdAsync('rollback-action');

        expect(writeExistingSessionDraftSpy).toHaveBeenCalledWith(expect.objectContaining({ patch: { text: 'edit\n\nhalf a thought' } }));
        await screen.unmount();
    });

    it('does not prefill the draft when rollback is only routed to an approval request', async () => {
        executeSpy.mockResolvedValueOnce({
            ok: true,
            result: {
                kind: 'approval_request_created',
                artifactId: 'artifact-1',
                actionId: 'session.rollback',
            },
        });

        const { TranscriptRollbackActionButton } = await import('./TranscriptRollbackActionButton');
        const screen = await renderScreen(
            <TranscriptRollbackActionButton
                sessionId="session-1"
                testID="rollback-action"
                target={{ type: 'before_user_message', userMessageSeq: 7 }}
                restoredDraftText="edit this prompt"
            />,
        );
        await screen.pressByTestIdAsync('rollback-action');

        expect(writeExistingSessionDraftSpy).not.toHaveBeenCalled();
        expect(getTranscriptModalMockRef().current?.spies.alert).not.toHaveBeenCalled();
        await screen.unmount();
    });

});
