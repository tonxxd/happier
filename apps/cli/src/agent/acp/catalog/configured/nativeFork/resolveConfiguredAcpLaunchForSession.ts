import type { Credentials } from '@/persistence';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { buildProfileEnvOverlay } from '@/settings/profiles/buildProfileEnvOverlay';
import { readProfilesFromAccountSettings } from '@/settings/profiles/readProfilesFromAccountSettings';
import { resolveProfileForBackendTarget } from '@/settings/profiles/resolveProfileForAgent';
import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol';

import { materializeConfiguredAcpEnvironment } from '../materializeConfiguredAcpEnvironment';
import { resolveConfiguredAcpBackendFromAccountSettings } from '../resolveConfiguredAcpBackendFromAccountSettings';

/** The command and environment the Session's own agent was started with, or null when it is no longer set up. */
export async function resolveConfiguredAcpLaunchForSession(params: Readonly<{
  metadata: Record<string, unknown>;
  credentials: Credentials;
  processEnv: NodeJS.ProcessEnv;
}>): Promise<Readonly<{ command: string; args: readonly string[]; env: NodeJS.ProcessEnv }> | null> {
  const accountSettings = getActiveAccountSettingsSnapshot()?.settings as Readonly<Record<string, unknown>> | undefined;
  const backendId = readAcpConfiguredBackendV1FromMetadata(params.metadata)?.backendId;
  const backend = accountSettings && backendId
    ? resolveConfiguredAcpBackendFromAccountSettings(accountSettings, backendId)
    : null;
  if (!accountSettings || !backend) return null;

  const profileId = typeof params.metadata.profileId === 'string' ? params.metadata.profileId.trim() : '';
  let profileEnv: Record<string, string> = {};
  if (profileId) {
    const backendTarget = { kind: 'configuredAcpBackend' as const, backendId: backend.backendId };
    const profile = resolveProfileForBackendTarget({
      backendTarget, query: profileId, customProfiles: readProfilesFromAccountSettings(accountSettings).customProfiles,
    });
    profileEnv = (await buildProfileEnvOverlay({
      backendTarget, profile, accountSettings, credentials: params.credentials, processEnv: params.processEnv,
      promptSecretFn: null, startedBy: 'daemon',
    })).envOverlayExpanded;
  }
  return {
    command: backend.command,
    args: backend.args,
    env: {
      ...params.processEnv,
      ...profileEnv,
      ...materializeConfiguredAcpEnvironment({ backend, accountSettings, credentials: params.credentials, processEnv: params.processEnv }),
      NODE_ENV: 'production',
      DEBUG: '',
    },
  };
}
