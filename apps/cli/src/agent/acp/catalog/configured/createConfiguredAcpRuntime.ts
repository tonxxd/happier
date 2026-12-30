import { buildCustomAcpSessionControlV1, resolveCustomAcpNativeForkKind } from '@happier-dev/agents';

import type { AcpBackend, AcpPermissionHandler } from '@/agent/acp/AcpBackend';
import { createAcpRuntime } from '@/agent/acp/runtime/createAcpRuntime';
import type { McpServerConfig } from '@/agent';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import type { PermissionMode } from '@/api/types';
import type { MessageBuffer } from '@/ui/ink/messageBuffer';
import { logger } from '@/ui/logger';
import type { SessionProviderInputConsumer } from '@/agent/runtime/sessionInput/types';

import { createConfiguredAcpBackend } from './createConfiguredAcpBackend';
import type { ResolvedConfiguredAcpBackend } from './resolveConfiguredAcpBackendFromAccountSettings';

type CreateConfiguredAcpRuntimeParams = Readonly<{
  backend: ResolvedConfiguredAcpBackend;
  loggerLabel: string;
  directory: string;
  session: ApiSessionClient;
  messageBuffer: MessageBuffer;
  mcpServers: Record<string, McpServerConfig>;
  permissionHandler: AcpPermissionHandler;
  launchEnv: Readonly<Record<string, string>>;
  processEnv?: NodeJS.ProcessEnv;
  onThinkingChange: (thinking: boolean) => void;
  getPermissionMode?: () => PermissionMode | null | undefined;
  onSessionIdChange?: (nextSessionId: string | null) => void;
  memoryRecallGuidance?: Parameters<typeof createAcpRuntime>[0]['memoryRecallGuidance'];
  providerInputConsumer: SessionProviderInputConsumer<unknown, unknown>;
}>;

export function createConfiguredAcpRuntime(params: CreateConfiguredAcpRuntimeParams) {
  let activeBackend: AcpBackend | null = null;

  return createAcpRuntime({
    provider: `acp:${params.backend.backendId}`,
    directory: params.directory,
    happierSessionId: params.session.sessionId,
    processEnv: params.processEnv,
    session: params.session,
    messageBuffer: params.messageBuffer,
    mcpServers: params.mcpServers,
    permissionHandler: params.permissionHandler,
    onThinkingChange: params.onThinkingChange,
    sessionIdentity: {
      kind: 'persist-bound',
      persistBound: async (event) => {
        if (!activeBackend) return;
        const resume = activeBackend.getNegotiatedSessionResumeSupport();
        const load = params.backend.capabilities.supportsLoadSession && activeBackend.getNegotiatedSessionLoadSupport() === true;
        const nativeFork = resolveCustomAcpNativeForkKind(activeBackend.getNegotiatedAgentName());
        const reopenable = load || resume;
        if (!reopenable && !params.session.getMetadataSnapshot()?.customAcpFreshStartV1) return;
        await Promise.resolve(params.session.updateMetadata((metadata) => {
          const { customAcpFreshStartV1: _started, ...current } = metadata;
          return reopenable ? {
            ...current,
            customAcpSessionId: event.vendorSessionId,
            ...(resume || nativeFork ? {
              customAcpSessionControlV1: buildCustomAcpSessionControlV1({ sessionId: event.vendorSessionId, resume, nativeFork }),
            } : {}),
          } : current;
        }));
      },
    },
    memoryRecallGuidance: params.memoryRecallGuidance,
    pendingQueue: {
      drainAfterStartOrLoad: true,
      // Exact pending actions such as send-now/interrupt must be claimable while a turn is in
      // flight. The server keeps ordinary queued messages waiting until the turn ends.
      drainDuringTurn: true,
      inputConsumer: params.providerInputConsumer,
    },
    ensureBackend: async () => {
      const permissionMode = params.getPermissionMode?.() ?? undefined;
      const backend = createConfiguredAcpBackend({
        cwd: params.directory,
        backend: params.backend,
        launchEnv: params.launchEnv,
        env: params.processEnv,
        happierSessionId: params.session.sessionId,
        mcpServers: params.mcpServers,
        permissionHandler: params.permissionHandler,
        ...(permissionMode ? { permissionMode } : {}),
      });
      activeBackend = backend;
      logger.debug(`[${params.loggerLabel}] Backend created`);
      return backend;
    },
    createReplayBackend: async () => {
      return createConfiguredAcpBackend({
        cwd: params.directory,
        backend: params.backend,
        launchEnv: params.launchEnv,
        env: params.processEnv,
        happierSessionId: params.session.sessionId,
        mcpServers: params.mcpServers,
        permissionHandler: params.permissionHandler,
      });
    },
  });
}
