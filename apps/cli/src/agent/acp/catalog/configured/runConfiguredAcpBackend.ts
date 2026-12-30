import type { Credentials } from '@/persistence';
import type { PermissionMode } from '@/api/types';
import { logger } from '@/ui/logger';
import { initialMachineMetadata } from '@/daemon/machine/metadata';
import { formatProviderPromptErrorMessage } from '@/agent/runtime/formatProviderPromptErrorMessage';
import { createModelRouteSwitchNotes } from '@/agent/modelRoutes/describeModelRouteSwitch';
import { runStandardAcpProvider, type StandardAcpProviderRunOptions } from '@/agent/runtime/runStandardAcpProvider';

import { readModelRouteHarnessSettings } from './modelRouteHarness';
import { prepareConfiguredAcpLaunch } from './prepareConfiguredAcpLaunch';
import { resolveConfiguredAcpBackendFromAccountSettings } from './resolveConfiguredAcpBackendFromAccountSettings';
import { resolveConfiguredAcpBackendStartupOverrides } from './resolveConfiguredAcpBackendStartupOverrides';
import { createConfiguredAcpRuntime } from './createConfiguredAcpRuntime';
import { buildConfiguredAcpBackendSessionMetadata } from './buildConfiguredAcpBackendSessionMetadata';

export async function runConfiguredAcpBackend(
  opts: StandardAcpProviderRunOptions & {
    credentials: Credentials;
    permissionMode?: PermissionMode;
    configuredAcpBackendId: string;
  },
): Promise<void> {
  const accountSettings = opts.accountSettingsContext?.settings as Readonly<Record<string, unknown>> | null | undefined;
  if (!accountSettings) {
    throw new Error('Configured ACP backends require account settings to be loaded');
  }

  const backend = resolveConfiguredAcpBackendFromAccountSettings(accountSettings, opts.configuredAcpBackendId);
  if (!backend) {
    throw new Error(`Configured ACP backend not found: ${opts.configuredAcpBackendId}`);
  }

  const describeSwitch = createModelRouteSwitchNotes();
  let showNote: (message: string) => void = () => {};
  const launch = await prepareConfiguredAcpLaunch({
    backend,
    accountSettings,
    credentials: opts.credentials,
    onModelRouteAnswer: (answer) => {
      const note = describeSwitch(answer);
      if (note) showNote(note);
    },
  });

  const run = () => runStandardAcpProvider({
    ...opts,
    backendTarget: { kind: 'configuredAcpBackend', backendId: backend.backendId },
    ...resolveConfiguredAcpBackendStartupOverrides(opts, backend),
  }, {
    flavor: `acp:${backend.backendId}`,
    backendDisplayName: backend.title,
    uiLogPrefix: `[${backend.title}]`,
    providerName: backend.title,
    waitingForCommandLabel: backend.title,
    agentMessageType: `acp:${backend.backendId}`,
    machineMetadata: initialMachineMetadata,
    loadTerminalDisplay: async () => {
      const [{ default: React }, { CatalogDefinedAcpTerminalDisplay }] = await Promise.all([
        import('react'),
        import('../ui/CatalogDefinedAcpTerminalDisplay'),
      ]);
      return (props) => React.createElement(CatalogDefinedAcpTerminalDisplay, { ...props, title: backend.title });
    },
    // Same configured-backend declaration the ACP protocol owner enforces against the
    // negotiated handshake, so a backend that promises resume never silently starts fresh.
    // A conversation this agent already proved it can reopen is held to the same promise.
    declaredSessionLoadSupport: backend.capabilities.supportsLoadSession || Boolean(opts.resume?.trim()),
    beforeInitializeSession: ({ metadata }) => {
      Object.assign(metadata, buildConfiguredAcpBackendSessionMetadata({
        backendId: backend.backendId,
        title: backend.title,
      }));
    },
    createRuntime: ({ directory, machineId, session, messageBuffer, mcpServers, permissionHandler, setThinking, getPermissionMode, memoryRecallGuidanceEnabled, processEnv, providerInputConsumer }) => {
      showNote = (message) => session.sendSessionEvent({ type: 'message', message });
      return createConfiguredAcpRuntime({
        backend,
        loggerLabel: `${backend.title}ACP`,
        directory,
        session,
        messageBuffer,
        mcpServers,
        permissionHandler,
        launchEnv: launch.env,
        modelRoute: readModelRouteHarnessSettings(accountSettings, backend.backendId),
        reopensConversation: Boolean(opts.resume?.trim()),
        processEnv,
        onThinkingChange: setThinking,
        getPermissionMode,
        memoryRecallGuidance: {
          enabled: memoryRecallGuidanceEnabled,
          machineId,
        },
        providerInputConsumer,
      });
    },
    onAttachMetadataSnapshotMissing: (error) => {
      logger.debug(
        `[acp:${backend.backendId}] Failed to fetch session metadata snapshot before attach startup update; continuing without metadata write (non-fatal)`,
        error ?? undefined,
      );
    },
    formatPromptErrorMessage: formatProviderPromptErrorMessage,
  });
  try {
    await run();
  } finally {
    await launch.close();
  }
}
