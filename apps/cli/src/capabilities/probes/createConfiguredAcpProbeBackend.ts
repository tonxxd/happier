import type { BackendTargetRefV1 } from '@happier-dev/protocol';

import type { AgentBackend } from '@/agent/core';
import type { AcpPermissionHandler } from '@/agent/acp/AcpBackend';
import { createConfiguredAcpBackend } from '@/agent/acp/catalog/configured/createConfiguredAcpBackend';
import {
  applyModelRouteHarness,
  buildModelRouteHarnessOption,
  readModelRouteHarnessSettings,
} from '@/agent/acp/catalog/configured/modelRouteHarness';
import { prepareConfiguredAcpLaunch } from '@/agent/acp/catalog/configured/prepareConfiguredAcpLaunch';
import { resolveConfiguredAcpBackendFromAccountSettings } from '@/agent/acp/catalog/configured/resolveConfiguredAcpBackendFromAccountSettings';
import type { CatalogAgentId } from '@/backends/types';
import type { Credentials } from '@/persistence';

export async function createConfiguredAcpProbeBackend(params: Readonly<{
  agentId: CatalogAgentId;
  backendTarget?: BackendTargetRefV1;
  cwd: string;
  accountSettings?: Readonly<Record<string, unknown>> | null;
  credentials?: Credentials | null;
  processEnv?: NodeJS.ProcessEnv;
}>): Promise<AgentBackend | null> {
  if (params.agentId !== 'customAcp') return null;
  if (params.backendTarget?.kind !== 'configuredAcpBackend') return null;
  if (!params.accountSettings || !params.credentials) return null;

  const backend = resolveConfiguredAcpBackendFromAccountSettings(
    params.accountSettings,
    params.backendTarget.backendId,
  );
  if (!backend) return null;

  const selectedEnvironmentOverlay = Object.fromEntries(
    Object.entries(params.processEnv ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && process.env[entry[0]] !== entry[1],
    ),
  );
  const launch = await prepareConfiguredAcpLaunch({
    backend,
    accountSettings: params.accountSettings,
    credentials: params.credentials,
    processEnv: params.processEnv,
  });

  const permissionHandler: AcpPermissionHandler = {
    handleToolCall: async () => ({ decision: 'abort' }),
  };

  const modelRoute = readModelRouteHarnessSettings(params.accountSettings, backend.backendId);
  const probe = createConfiguredAcpBackend({
    cwd: params.cwd,
    ...applyModelRouteHarness({
      harness: modelRoute?.harness ?? 'agent',
      backend,
      launchEnv: { ...selectedEnvironmentOverlay, ...launch.env },
      contextWindow: modelRoute?.contextWindow ?? 0,
      processEnv: params.processEnv,
    }),
    mcpServers: {},
    permissionHandler,
    onDisposed: launch.close,
  });
  if (modelRoute) {
    const readOptions = probe.getSessionConfigOptionsState.bind(probe);
    // Offered next to the agent's own options, so a new chat can choose for itself.
    probe.getSessionConfigOptionsState = () => {
      const options = readOptions();
      return options ? [...options, buildModelRouteHarnessOption(backend, modelRoute)] : null;
    };
  }
  return probe;
}
