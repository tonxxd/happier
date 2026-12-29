import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildCodexAgentRuntimeDescriptor } from '@happier-dev/agents';

import { logger } from '@/utils/logger';

import { forkCodexAppServerConversationNative } from './nativeFork';
import { codexAppServerProviderNativeForkHandler } from './providerNativeForkHandler';

vi.mock('@/utils/logger', () => ({
  logger: {
    debug: vi.fn(),
  },
}));

vi.mock('./nativeFork', () => ({
  forkCodexAppServerConversationNative: vi.fn(async () => ({ type: 'success', vendorSessionId: 'forked-thread' })),
}));

describe('codexAppServerProviderNativeForkHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(forkCodexAppServerConversationNative).mockResolvedValue({ type: 'success', vendorSessionId: 'forked-thread' });
  });
    it('passes the selected parent model to the native fork', async () => {
        const parentMetadata = {
            agentRuntimeDescriptorV1: buildCodexAgentRuntimeDescriptor({ backendMode: 'appServer', vendorSessionId: 'parent-thread', home: 'user' }),
            modelOverrideV1: { v: 1, updatedAt: 3, modelId: 'synthetic-model' },
        };
        await codexAppServerProviderNativeForkHandler({
            credentials: {} as never, agentId: 'codex', parentSessionId: 'parent',
            parentRawSession: { metadata: parentMetadata }, parentMetadata,
            directory: '/repo', forkPoint: { type: 'latest' }, targetSeqInclusive: 10,
            resolveParentProcessEnv: async () => process.env, resolveOpenTurnStartSeq: async () => null,
        });
        expect(vi.mocked(forkCodexAppServerConversationNative).mock.calls[0]?.[0].model).toBe('synthetic-model');
    });
  it('preserves connected-service group affinity in fork metadata', async () => {
    const parentMetadata = {
      agentRuntimeDescriptorV1: buildCodexAgentRuntimeDescriptor({
        backendMode: 'appServer',
        vendorSessionId: 'parent-thread',
        home: 'connectedService',
        connectedServiceId: 'openai-codex',
        connectedServiceGroupId: 'main',
        homePath: '/tmp/connected-codex-home',
        sqliteHomePath: '/tmp/shared-codex-state',
      }),
    };

    const result = await codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
    });

    expect(forkCodexAppServerConversationNative).toHaveBeenCalledWith({
      directory: '/repo',
      parentCodexSessionId: 'parent-thread',
      processEnv: expect.objectContaining({
        CODEX_HOME: '/tmp/connected-codex-home',
        CODEX_SQLITE_HOME: '/tmp/shared-codex-state',
      }),
    });
    expect(logger.debug).toHaveBeenCalledWith(
      '[CodexAppServerFork] attempting native latest fork',
      expect.objectContaining({
        agentId: 'codex',
        parentSessionId: 'session-parent',
        backendMode: 'appServer',
        forkPointType: 'latest',
        hasRuntimeDescriptor: true,
        hasVendorSessionId: true,
        hasRuntimeHomePath: true,
      }),
    );
        expect(logger.debug).toHaveBeenCalledWith(
      '[CodexAppServerFork] native latest fork succeeded',
      expect.objectContaining({
        agentId: 'codex',
        parentSessionId: 'session-parent',
        hasForkedVendorSessionId: true,
        fallbackResult: 'native_fork_succeeded',
      }),
    );
    expect(result?.metadata.agentRuntimeDescriptorV1).toMatchObject({
      providerId: 'codex',
      provider: {
        vendorSessionId: 'forked-thread',
        home: 'connectedService',
        connectedServiceId: 'openai-codex',
        connectedServiceGroupId: 'main',
        providerExtra: {
          runtimeAffinity: {
            vendorSessionId: 'forked-thread',
            home: 'connectedService',
            connectedServiceId: 'openai-codex',
            connectedServiceGroupId: 'main',
          },
        },
      },
    });
    expect(JSON.stringify(result?.metadata.agentRuntimeDescriptorV1)).not.toContain('/tmp/connected-codex-home');
    expect(JSON.stringify(result?.metadata.agentRuntimeDescriptorV1)).not.toContain('/tmp/shared-codex-state');
    expect(result?.spawn.environmentVariables).toEqual({
      CODEX_HOME: '/tmp/connected-codex-home',
      CODEX_SQLITE_HOME: '/tmp/shared-codex-state',
    });
  });

  describe('from a message', () => {
    const turn = (n: number, user: number, end: number | null, extra: Record<string, unknown> = {}) => ({
      turnId: `happier-${n}`, provider: 'codex', providerTurnId: `codex-${n}`, status: end === null ? 'in_progress' : 'completed',
      startedAt: n, updatedAt: n,
      transcriptAnchors: { startUserMessageSeq: user, userMessageSeqs: [user], startSeqInclusive: user - 1, ...(end === null ? {} : { endSeqInclusive: end }) },
      ...extra,
    });
    const forkFrom = async (seq: number, targetRole: 'user' | 'agent', turns: readonly unknown[]) => {
      vi.spyOn(axios, 'get').mockResolvedValue({ status: 200, data: { v: 1, sessionId: 'session-parent', updatedAt: 9, turns } });
      const parentMetadata = {
        agentRuntimeDescriptorV1: buildCodexAgentRuntimeDescriptor({ backendMode: 'appServer', vendorSessionId: 'parent-thread', home: 'user' }),
      };
      const result = await codexAppServerProviderNativeForkHandler({
        credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array([1]) } },
        agentId: 'codex', parentSessionId: 'session-parent', parentRawSession: {}, parentMetadata, directory: '/repo',
        forkPoint: { type: 'seq', upToSeqInclusive: seq }, targetSeqInclusive: seq, targetRole,
        resolveParentProcessEnv: async () => process.env, resolveOpenTurnStartSeq: async () => null,
      });
      return { cut: vi.mocked(forkCodexAppServerConversationNative).mock.calls.at(-1)?.[0].cut, shownThrough: result?.parentCutoffSeqInclusive };
    };
    const TURNS = [turn(2, 5, 14), turn(1, 1, 3)];
    afterEach(() => { vi.restoreAllMocks(); });

    it('forks through the turn of the chosen reply and shows the parent as far as the child knows it', async () => {
      expect(await forkFrom(2, 'agent', TURNS)).toEqual({ cut: { position: 'through', turnId: 'codex-1' }, shownThrough: 3 });
      // Codex can only stop between turns, so a reply in the middle brings the rest of its turn along.
      expect(await forkFrom(6, 'agent', TURNS)).toEqual({ cut: { position: 'through', turnId: 'codex-2' }, shownThrough: 14 });
    });

    it('forks before the turn that the chosen message of the user started', async () => {
      expect(await forkFrom(5, 'user', TURNS)).toEqual({ cut: { position: 'before', turnId: 'codex-2' }, shownThrough: undefined });
      // Also while Codex is still answering it.
      expect(await forkFrom(16, 'user', [...TURNS, turn(3, 16, null)])).toMatchObject({ cut: { position: 'before', turnId: 'codex-3' } });
    });

    it.each([
      ['in_progress', 17, 'agent', [...TURNS, turn(3, 16, null)]],
      ['sent_during_turn', 8, 'user', [turn(2, 5, 14, { transcriptAnchors: { startUserMessageSeq: 5, userMessageSeqs: [5, 8], endSeqInclusive: 14 } })]],
      ['not_in_history', 20, 'agent', TURNS],
      ['not_in_history', 4, 'user', TURNS],
      ['not_in_history', 6, 'agent', [turn(2, 5, 14, { providerTurnId: undefined })]],
      ['not_in_history', 6, 'agent', [turn(2, 5, 14, { rollback: { state: 'rolled_back', updatedAt: 1 } })]],
    ] as const)('reports %s for message %i and asks Codex for nothing', async (reason, seq, role, turns) => {
      await expect(forkFrom(seq, role, turns)).rejects.toMatchObject({ name: 'ProviderNativeForkPointUnavailableError', reason });
      expect(forkCodexAppServerConversationNative).not.toHaveBeenCalled();
    });

    it('passes on the reason Codex itself has', async () => {
      vi.mocked(forkCodexAppServerConversationNative).mockResolvedValue({ type: 'point_unavailable', reason: 'agent_outdated' });
      await expect(forkFrom(2, 'agent', TURNS)).rejects.toMatchObject({ reason: 'agent_outdated' });
    });
  });

  it('surfaces a native failure before dispatch instead of flattening it to unsupported', async () => {
    const failure = new Error('app server launch failed');
    vi.mocked(forkCodexAppServerConversationNative).mockResolvedValueOnce({
      type: 'failed_before_dispatch',
      error: failure,
    });
    const parentMetadata = {
      codexBackendMode: 'appServer',
      codexSessionId: 'parent-thread',
    };
    await expect(codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
    })).rejects.toMatchObject({
      name: 'ProviderNativeForkFailedBeforeDispatchError',
      cause: failure,
    });
    expect(logger.debug).toHaveBeenCalledWith(
      '[CodexAppServerFork] native latest fork failed',
      expect.objectContaining({
        agentId: 'codex',
        parentSessionId: 'session-parent',
        errorMessage: 'app server launch failed',
        fallbackResult: 'failed_before_dispatch',
      }),
    );
  });

  it('surfaces an indeterminate dispatched fork without allowing replay', async () => {
    vi.mocked(forkCodexAppServerConversationNative).mockResolvedValueOnce({
      type: 'indeterminate_after_dispatch',
      error: new Error('Codex app-server request thread/fork timed out'),
    });
    const parentMetadata = {
      codexBackendMode: 'appServer',
      codexSessionId: 'parent-thread',
    };

    await expect(codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
    })).rejects.toMatchObject({ name: 'ProviderNativeForkIndeterminateError' });

    expect(logger.debug).toHaveBeenCalledWith(
      '[CodexAppServerFork] native latest fork outcome is indeterminate',
      expect.objectContaining({
        agentId: 'codex',
        parentSessionId: 'session-parent',
        fallbackResult: 'do_not_replay_outcome_unknown',
      }),
    );
  });

  it('preserves an operation-owned abort for the tracked operation terminalizer', async () => {
    const controller = new AbortController();
    const abortError = Object.assign(new Error('Action operation cancelled'), { name: 'AbortError' });
    vi.mocked(forkCodexAppServerConversationNative).mockRejectedValueOnce(abortError);
    controller.abort();
    const parentMetadata = {
      codexBackendMode: 'appServer',
      codexSessionId: 'parent-thread',
    };

    await expect(codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
      signal: controller.signal,
    })).rejects.toBe(abortError);

    expect(forkCodexAppServerConversationNative).toHaveBeenCalledWith(expect.objectContaining({
      signal: controller.signal,
    }));
  });

  it('redacts sensitive values from provider-level native fork failure diagnostics', async () => {
    const parentVendorSessionId = '019d94f3-0a6f-7c41-bb18-d26425384658';
    const bearerToken = 'sk-proj-provider-wrapper-secret-token-1234567890';
    const accessToken = 'access-token-provider-wrapper-secret-abcdef';
    const authHeaderToken = 'auth-header-provider-wrapper-secret-uvwxyz';
    const threadId = 'thread_provider_wrapper_secret_abcdef';
    const failure = Object.assign(
      new Error(`failed parent ${parentVendorSessionId}; Authorization: Bearer ${bearerToken}; accessToken=${accessToken}; authHeader=Bearer ${authHeaderToken}; CODEX_THREAD_ID=${threadId}`),
      { code: 'E_PROVIDER_FORK' },
    );
    vi.mocked(forkCodexAppServerConversationNative).mockResolvedValueOnce({
      type: 'indeterminate_after_dispatch',
      error: failure,
    });
    const parentMetadata = {
      codexBackendMode: 'appServer',
      codexSessionId: parentVendorSessionId,
    };

    await expect(codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
    })).rejects.toMatchObject({ name: 'ProviderNativeForkIndeterminateError' });
    const serializedDiagnostics = JSON.stringify(vi.mocked(logger.debug).mock.calls);
    expect(serializedDiagnostics).not.toContain(parentVendorSessionId);
    expect(serializedDiagnostics).not.toContain(bearerToken);
    expect(serializedDiagnostics).not.toContain(accessToken);
    expect(serializedDiagnostics).not.toContain(authHeaderToken);
    expect(serializedDiagnostics).not.toContain(threadId);

    expect(logger.debug).toHaveBeenCalledWith(
      '[CodexAppServerFork] native latest fork outcome is indeterminate',
      expect.objectContaining({
        agentId: 'codex',
        parentSessionId: 'session-parent',
        errorName: 'Error',
        errorCode: 'E_PROVIDER_FORK',
        fallbackResult: 'do_not_replay_outcome_unknown',
      }),
    );
    const failedCall = vi.mocked(logger.debug).mock.calls.find(([message]) => message === '[CodexAppServerFork] native latest fork outcome is indeterminate');
    const errorMessage = String((failedCall?.[1] as { errorMessage?: unknown } | undefined)?.errorMessage ?? '');
    expect(errorMessage).toContain('failed parent');
    expect(errorMessage).toContain('[REDACTED]');
  });

  it('does not include raw vendor resume ids in provider-level fork diagnostics', async () => {
    vi.mocked(forkCodexAppServerConversationNative).mockResolvedValueOnce({ type: 'unsupported' });
    const parentMetadata = {
      codexBackendMode: 'appServer',
      codexSessionId: 'raw-parent-provider-thread-id',
    };

    await expect(codexAppServerProviderNativeForkHandler({
      credentials: {} as never,
      agentId: 'codex',
      parentSessionId: 'session-parent',
      parentRawSession: { metadata: parentMetadata },
      parentMetadata,
      directory: '/repo',
      forkPoint: { type: 'latest' },
      targetSeqInclusive: 10,
      resolveParentProcessEnv: async () => process.env,
      resolveOpenTurnStartSeq: async () => null,
    })).resolves.toBeNull();

    expect(JSON.stringify(vi.mocked(logger.debug).mock.calls)).not.toContain('raw-parent-provider-thread-id');
  });
});
