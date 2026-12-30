import type { BackendTargetRefV1 } from '@happier-dev/protocol';

import { buildConfiguredAcpBackendSessionMetadata } from '@/agent/acp/catalog/configured/buildConfiguredAcpBackendSessionMetadata';
import { resolveConfiguredAcpBackendFromAccountSettings } from '@/agent/acp/catalog/configured/resolveConfiguredAcpBackendFromAccountSettings';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';

export type ReplaySeededChildIdentity = Readonly<{
  /** Recorded as the child's `flavor`. */
  flavor: string;
  /** Catalog Agent id recorded as the child's fork hint. */
  providerHintAgentId: string;
  /** Identity metadata the child needs beyond its flavor. */
  metadata: Record<string, unknown>;
}>;

/**
 * Which Agent a Replay-seeded child belongs to, in the vocabulary its row persists.
 *
 * The row is committed before its runner attaches, and attaching preserves the
 * identity it finds. A configured ACP backend therefore has to be named here
 * exactly as its own runner names it, or the child could not be reopened.
 */
export function resolveReplaySeededChildIdentity(backendTarget: BackendTargetRefV1): ReplaySeededChildIdentity {
  if (backendTarget.kind === 'builtInAgent') {
    return { flavor: backendTarget.agentId, providerHintAgentId: backendTarget.agentId, metadata: {} };
  }
  const { backendId } = backendTarget;
  const settings = getActiveAccountSettingsSnapshot()?.settings as Readonly<Record<string, unknown>> | undefined;
  const backend = settings ? resolveConfiguredAcpBackendFromAccountSettings(settings, backendId) : null;
  return {
    flavor: `acp:${backendId}`,
    providerHintAgentId: 'customAcp',
    metadata: buildConfiguredAcpBackendSessionMetadata({ backendId, title: backend?.title ?? backendId }),
  };
}
