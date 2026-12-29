import type { McpServerConfig } from '@/agent';
import { createHappierMcpBridge } from '@/agent/runtime/createHappierMcpBridge';
import type { Credentials } from '@/persistence';
import { logger } from '@/ui/logger';
import {
  readSessionMcpSelectionV1FromMetadata,
  type AccountSettings,
} from '@happier-dev/protocol';

import { readMcpServersSettingsFromAccountSettings } from '../servers/readMcpServersSettingsFromAccountSettings';
import { resolveManagedSessionMcpSelectionForDirectory } from '../servers/resolveManagedSessionMcpSelectionForDirectory';
import {
  deriveSettingsSecretsKeyForCredentials,
  deriveSettingsSecretsReadKeysForCredentials,
  indexSavedSecretsByIdFromAccountSettings,
} from '../servers/resolveMcpValueRefPlaintext';
import { materializeMcpServerConfigRecord } from '../servers/materializeMcpServerConfigRecord';
import { mergeWithBuiltInHappierMcpServer } from '../servers/mergeWithBuiltInHappierMcpServer';
import { resolveBundledSkydiveMcpServer } from '../servers/resolveBundledSkydiveMcpServer';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents';

import type { HappyMcpSessionClient } from '../startHappyServer';

export async function resolveRunnerMcpServers(params: Readonly<{
  session: HappyMcpSessionClient;
  credentials: Credentials;
  accountSettings: AccountSettings | null;
  machineId: string;
  directory: string;
  sessionMetadata?: Readonly<Record<string, unknown>> | null;
  env?: NodeJS.ProcessEnv;
  tmpDir?: string | null;
  commandMode?: NonNullable<Parameters<typeof createHappierMcpBridge>[1]>['commandMode'];
  requestedBuiltInMcpPort?: number;
  advertiseBuiltInDirectEndpoint?: boolean;
}>): Promise<Readonly<{
  happierMcpServer: { url: string; stop: () => void };
  mcpServers: Record<string, McpServerConfig>;
}>> {
  const env = params.env ?? process.env;
  const accountSettings = params.accountSettings ?? null;
  const sessionMetadata = params.sessionMetadata ?? params.session.getMetadataSnapshot?.() ?? null;
  const isMacGptSession = resolveAgentIdFromSessionMetadata(sessionMetadata) === 'codex'
    && (() => {
      const os = typeof (sessionMetadata as Record<string, unknown> | null)?.os === 'string'
        ? String((sessionMetadata as Record<string, unknown>).os)
        : '';
      return os === 'darwin';
    })();
  const skydiveMcpServer = resolveBundledSkydiveMcpServer({
    platform: process.platform,
    arch: process.arch,
    startableSessions: isMacGptSession,
    env,
  });

  const builtIn = await createHappierMcpBridge(params.session, {
    commandMode: params.commandMode,
    credentials: params.credentials,
    accountSettings,
    sessionMetadata: params.sessionMetadata ?? params.session.getMetadataSnapshot?.(),
    ...(params.advertiseBuiltInDirectEndpoint === true ? { advertiseDirectEndpoint: true } : {}),
    ...(typeof params.requestedBuiltInMcpPort === 'number'
      ? { requestedPort: params.requestedBuiltInMcpPort }
      : {}),
  });

  if (!accountSettings) {
    return {
      happierMcpServer: builtIn.happierMcpServer,
      mcpServers: {
        ...builtIn.mcpServers,
        ...(skydiveMcpServer ? { skydive: skydiveMcpServer } : {}),
      },
    };
  }

  const mcpSettings = readMcpServersSettingsFromAccountSettings(accountSettings);
  const resolvedSelection = resolveManagedSessionMcpSelectionForDirectory({
    settings: mcpSettings,
    machineId: params.machineId,
    directory: params.directory,
    selection: readSessionMcpSelectionV1FromMetadata(params.sessionMetadata ?? null),
  });

  const savedSecretsById = indexSavedSecretsByIdFromAccountSettings(accountSettings);
  const settingsSecretsKey = deriveSettingsSecretsKeyForCredentials(params.credentials);
  const settingsSecretsReadKeys = deriveSettingsSecretsReadKeysForCredentials(params.credentials);

  const materialized = await materializeMcpServerConfigRecord({
    resolved: {
      directory: params.directory,
      strictMode: resolvedSelection.strictMode,
      serversByName: resolvedSelection.selectedServersByName,
    },
    savedSecretsById,
    settingsSecretsKey,
    settingsSecretsReadKeys,
    processEnv: env,
    tmpDir: params.tmpDir ?? null,
    strictMode: mcpSettings.strictMode,
  });

  if (materialized.warnings.length > 0) {
    logger.infoFile('[mcp] Materialization warnings', {
      warningCount: materialized.warnings.length,
      warnings: materialized.warnings.map((w) => ({ serverName: w.serverName, code: w.code, detail: w.detail })),
    });
    for (const warning of materialized.warnings) {
      params.session.sendSessionEvent?.({
        type: 'message',
        message: `MCP server ${warning.serverName} was not started: ${warning.detail}`,
      });
    }
  }

  const withSkydive = skydiveMcpServer
    ? { ...materialized.mcpServers, skydive: skydiveMcpServer }
    : materialized.mcpServers;
  const merged = mergeWithBuiltInHappierMcpServer({ builtIn: builtIn.mcpServers, extra: withSkydive });
  return {
    happierMcpServer: {
      ...builtIn.happierMcpServer,
      stop: () => {
        try { builtIn.happierMcpServer.stop(); } finally { materialized.cleanup(); }
      },
    },
    mcpServers: merged,
  };
}
