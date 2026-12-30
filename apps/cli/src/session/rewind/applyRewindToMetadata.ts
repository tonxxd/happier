import { listVendorResumeIdMetadataKeys } from '@happier-dev/agents';
import { buildSessionRollbackRangesV1, readSessionRollbackRangesV1FromMetadata } from '@happier-dev/protocol';

import type { ReplaySeedV1 } from '@/agent/runtime/replaySeed/replaySeedV1';

/** What the agent continues from once the messages are gone. */
export type RewindContinuation =
  /** Its own shortened conversation. */
  | Readonly<{ kind: 'native'; metadata: Record<string, unknown> }>
  /** A new conversation that is told what was said before. */
  | Readonly<{ kind: 'seed'; seed: ReplaySeedV1 }>
  /** A new, empty conversation. */
  | Readonly<{ kind: 'fresh' }>;

/** They point at messages of the conversation that was replaced, or describe its running state. */
const REPLACED_CONVERSATION_KEYS = [
  'claudeLastAssistantUuid',
  'claudeLastCheckpointId',
  'sessionWorkStateV1',
  'sessionWorkflowActivityHeadlineV1',
  'sessionAgentActivityHeadlineV1',
  'sessionUsageLimitRecoveryV1',
] as const;

/** The descriptor names the conversation at more than one depth; how the agent is run has to stay. */
function withoutVendorSessionId(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'vendorSessionId')
    .map(([key, entry]) => [key, withoutVendorSessionId(entry)]));
}

function clearNativeConversation(metadata: Record<string, unknown>): void {
  for (const key of listVendorResumeIdMetadataKeys()) delete metadata[key];
  delete metadata.claudeTranscriptPath;
  delete metadata.customAcpSessionId;
  delete metadata.customAcpSessionControlV1;
  if (metadata.agentRuntimeDescriptorV1) {
    metadata.agentRuntimeDescriptorV1 = withoutVendorSessionId(metadata.agentRuntimeDescriptorV1);
  }
}

export function applyRewindToMetadata(params: Readonly<{
  metadata: Record<string, unknown>;
  userMessageSeq: number;
  startSeqInclusive: number;
  headSeqInclusive: number;
  continuation: RewindContinuation;
  nowMs: number;
}>): Record<string, unknown> {
  const { continuation, nowMs } = params;
  const next: Record<string, unknown> = { ...params.metadata };
  for (const key of REPLACED_CONVERSATION_KEYS) delete next[key];
  // A seed that is still waiting belongs to the conversation that was replaced.
  delete next.replaySeedV1;
  delete next.customAcpFreshStartV1;

  if (continuation.kind === 'native') {
    Object.assign(next, continuation.metadata);
  } else {
    clearNativeConversation(next);
    if (continuation.kind === 'seed') next.replaySeedV1 = continuation.seed;
    else if (next.acpConfiguredBackendV1) next.customAcpFreshStartV1 = { v: 1 };
  }

  next.sessionRollbackRangesV1 = buildSessionRollbackRangesV1({
    updatedAt: nowMs,
    ranges: [
      ...(readSessionRollbackRangesV1FromMetadata(next)?.ranges ?? []),
      {
        target: { type: 'before_user_message', userMessageSeq: params.userMessageSeq },
        startSeqInclusive: params.startSeqInclusive,
        endSeqInclusive: Math.max(params.userMessageSeq, params.headSeqInclusive),
        rolledBackAt: nowMs,
      },
    ],
  });
  return next;
}
