import { randomUUID } from 'node:crypto';

import { AGENT_IDS, evaluateAgentSessionCapabilitySupport, inferAgentIdFromSessionMetadata, type AgentId } from '@happier-dev/agents';
import {
  isSessionStopConfirmed,
  readSessionRollbackRangesV1FromMetadata,
  resolveSessionWorkspaceRootForMachine,
  type SessionRollbackRpcResult,
} from '@happier-dev/protocol';

import { readUserMessagesAround } from '@/agent/acp/catalog/configured/nativeFork/readUserMessagesAround';
import { isAuthenticationError } from '@/api/client/httpStatusError';
import {
  isProviderNativeForkPointUnavailableError,
  type ProviderNativeForkPointUnavailableReason,
} from '@/backends/forking/providerNativeForkHandler';
import { shouldResolveConnectedServiceAuthForSpawn } from '@/daemon/connectedServices/shouldResolveConnectedServiceAuthForSpawn';
import type { Credentials } from '@/persistence';
import { normalizeSpawnSessionDirectory } from '@/rpc/handlers/spawnSessionOptionsContract';
import { buildSessionAgentTransitionActivationBrief } from '@/session/agentTransition/buildSessionAgentTransitionActivationBrief';
import { hasCanonicalHostedTranscript } from '@/session/agentTransition/sessionContinuationInspection';
import { dispatchProviderNativeFork } from '@/session/fork/providerNativeForkDispatch';
import { resolveForkCutoffSeqInclusive } from '@/session/fork/resolveForkCutoffSeqInclusive';
import { resolveOpenTurnStartSeq } from '@/session/fork/resolveOpenTurnStartSeq';
import { updateSessionMetadataWithRetry } from '@/session/metadata/updateSessionMetadataWithRetry';
import { readSessionProjectedPendingInputCount } from '@/session/query/detectSessionTurnInFlight';
import { requestInactiveSessionResume } from '@/session/services/requestInactiveSessionResume';
import { requestSessionStop } from '@/session/services/requestSessionStop';
import { tryDecryptSessionMetadata } from '@/session/transport/encryption/sessionEncryptionContext';
import { fetchSessionByIdCompat } from '@/session/transport/http/sessionsHttp';
import { logger } from '@/ui/logger';

import { applyRewindToMetadata, type RewindContinuation } from './applyRewindToMetadata';
import { findFirstRowOfUserMessage } from './findFirstRowOfUserMessage';

type RewindFailure = Extract<SessionRollbackRpcResult, { ok: false }>;

const POINT_UNAVAILABLE_MESSAGES: Readonly<Record<Exclude<ProviderNativeForkPointUnavailableReason, 'nothing_before'>, string>> = {
  not_in_history: 'This message was not found in the agent\'s own history on this computer, so the chat cannot go back to it.',
  in_progress: 'The agent is still working on this message. Stop it first, then try again.',
  sent_during_turn: 'This message was sent while the agent was working, and the agent cannot go back to the middle of its work. Choose another message.',
  agent_outdated: 'The installed version of this agent cannot go back to an earlier message. Update the agent and try again.',
};

const fail = (errorCode: string, errorMessage: string): RewindFailure => ({ ok: false, errorCode, errorMessage });

const inFlight = new Map<string, Promise<SessionRollbackRpcResult>>();

export type RewindSessionParams = Readonly<{
  credentials: Credentials;
  machineId: string;
  sessionId: string;
  /** This message of the user and everything after it leave the conversation. */
  userMessageSeq: number;
  resolveExistingStateEnvironment?: (input: Readonly<{
    sessionId: string;
    metadata: Record<string, unknown>;
    targetPath: string;
  }>) => Promise<NodeJS.ProcessEnv>;
}>;

/**
 * Takes a chat back to just before one message of the user, in place.
 *
 * The agent's shortened conversation is made first, as a copy, so every refusal leaves the chat
 * untouched and running. Only then is the agent stopped, the chat pointed at the copy, and the
 * agent started again on it. The original conversation stays on disk.
 */
export async function rewindSession(params: RewindSessionParams): Promise<SessionRollbackRpcResult> {
  const running = inFlight.get(params.sessionId);
  if (running) return fail('rewind_in_progress', 'This chat is already going back to an earlier message.');
  const operation = runRewind(params).catch((error: unknown) => {
    if (isAuthenticationError(error)) throw error;
    logger.debug('[SESSION REWIND] failed', { sessionId: params.sessionId, error: error instanceof Error ? error.message : String(error) });
    return fail('unexpected', error instanceof Error ? error.message : 'The chat could not go back to this message.');
  });
  inFlight.set(params.sessionId, operation);
  try {
    return await operation;
  } finally {
    inFlight.delete(params.sessionId);
  }
}

async function runRewind(params: RewindSessionParams): Promise<SessionRollbackRpcResult> {
  const { credentials, sessionId, userMessageSeq } = params;
  const target = { type: 'before_user_message' as const, userMessageSeq };
  const readSession = async () => {
    const rawSession = await fetchSessionByIdCompat({ token: credentials.token, sessionId });
    const metadata = rawSession ? tryDecryptSessionMetadata({ credentials, rawSession }) as Record<string, unknown> | null : null;
    return rawSession && metadata ? { rawSession, metadata } : null;
  };

  const session = await readSession();
  if (!session) return fail('session_not_found', 'This chat could not be read.');
  const { rawSession, metadata } = session;
  if ((rawSession as { archivedAt?: unknown }).archivedAt != null) {
    return fail('session_archived', 'Unarchive this chat first.');
  }
  if (!hasCanonicalHostedTranscript(metadata)) {
    return fail('unsupported', 'This chat only mirrors a conversation of the agent, so it cannot go back to an earlier message here.');
  }
  const removed = readSessionRollbackRangesV1FromMetadata(metadata)?.ranges ?? [];
  // The answer to an earlier, identical request can get lost. Its work is done.
  if (removed.some((range) => range.target.type === 'before_user_message' && range.target.userMessageSeq === userMessageSeq)) {
    return { ok: true, target };
  }
  if (removed.some((range) => userMessageSeq >= range.startSeqInclusive && userMessageSeq <= range.endSeqInclusive)) {
    return fail('invalid_target', 'This message is no longer part of the chat.');
  }
  if ((readSessionProjectedPendingInputCount(rawSession) ?? 0) > 0) {
    return fail('pending_messages', 'Messages are still waiting to be sent in this chat. Send or remove them first.');
  }

  const agentId = inferAgentIdFromSessionMetadata(metadata, '__unknown__' as AgentId);
  const directory = resolveSessionWorkspaceRootForMachine({
    metadata, machineId: params.machineId, candidatePath: typeof metadata.path === 'string' ? metadata.path.trim() : '',
  }).machinePath;
  if (!AGENT_IDS.includes(agentId) || !directory) return fail('unsupported', 'This chat does not say which agent or folder it belongs to.');
  if (evaluateAgentSessionCapabilitySupport({ agentId, capability: 'sessionRollback.conversation', metadata }) !== 'supported') {
    return fail('unsupported', 'This agent cannot go back to an earlier message.');
  }
  const normalizedDirectory = normalizeSpawnSessionDirectory(directory, process.env);

  const { targetRole } = await resolveForkCutoffSeqInclusive({
    credentials, parentSessionId: sessionId, parentRawSession: rawSession, parentIsFork: true, targetSeqInclusive: userMessageSeq,
  });
  if (targetRole !== 'user') return fail('invalid_target', 'Only your own messages can be edited.');

  const resolved = await prepareContinuation({
    ...params, agentId, directory: normalizedDirectory, rawSession, metadata,
  });
  if ('errorCode' in resolved) return resolved;

  const startSeqInclusive = await findFirstRowOfUserMessage({ credentials, sessionId, rawSession, userMessageSeq });

  const stop = await requestSessionStop({ credentials, idOrPrefix: sessionId }).catch(() => null);
  if (!stop?.ok || !isSessionStopConfirmed(stop)) {
    return fail('stop_unconfirmed', 'The agent could not be stopped, so the chat was left as it is. Try again.');
  }

  const stopped = await readSession();
  if (!stopped) return fail('session_not_found', 'The agent was stopped, but the chat could not be read. Try again.');
  // Everything the agent still wrote while stopping goes too; anything newer is a new message.
  const headSeqInclusive = Math.max(userMessageSeq, typeof stopped.rawSession.seq === 'number' ? Math.trunc(stopped.rawSession.seq) : 0);
  const nowMs = Date.now();
  const committed = await updateSessionMetadataWithRetry({
    token: credentials.token,
    credentials,
    sessionId,
    rawSession: stopped.rawSession,
    updater: (current) => applyRewindToMetadata({
      metadata: current, userMessageSeq, startSeqInclusive, headSeqInclusive, continuation: resolved, nowMs,
    }),
  });

  const resumed = await requestInactiveSessionResume({
    credentials,
    sessionId,
    localId: `rewind:${randomUUID()}`,
    rawSession: { ...stopped.rawSession, seq: headSeqInclusive },
    metadata: committed.metadata,
  });
  // The chat did go back. An agent that is not running yet starts with the next message.
  if (!resumed.ok) {
    logger.warn('[SESSION REWIND] the agent did not start again', { sessionId, code: resumed.code, message: resumed.message });
  }
  return { ok: true, target };
}

async function prepareContinuation(params: RewindSessionParams & Readonly<{
  agentId: AgentId;
  directory: string;
  rawSession: NonNullable<Awaited<ReturnType<typeof fetchSessionByIdCompat>>>;
  metadata: Record<string, unknown>;
}>): Promise<RewindContinuation | RewindFailure> {
  const { credentials, sessionId, userMessageSeq, metadata, rawSession, agentId, directory } = params;
  const source = {
    credentials, parentSessionId: sessionId, parentRawSession: rawSession, parentMetadata: metadata, targetSeqInclusive: userMessageSeq,
  };
  const { upToTarget } = await readUserMessagesAround(source);
  const isFirstMessage = upToTarget.length < 2 && !metadata.forkV1;
  if (isFirstMessage) return { kind: 'fresh' };

  try {
    const native = await dispatchProviderNativeFork({
      ...source,
      agentId,
      directory,
      forkPoint: { type: 'seq', upToSeqInclusive: userMessageSeq },
      targetRole: 'user',
      replacesParent: true,
      ...(typeof (metadata.summary as { text?: unknown } | undefined)?.text === 'string'
        ? { childTitle: (metadata.summary as { text: string }).text }
        : {}),
      resolveParentProcessEnv: async () => {
        if (!shouldResolveConnectedServiceAuthForSpawn({ connectedServices: metadata.connectedServices })) return process.env;
        if (!params.resolveExistingStateEnvironment) throw new Error('The connected account of this chat is not available.');
        return await params.resolveExistingStateEnvironment({ sessionId, metadata, targetPath: directory });
      },
      resolveOpenTurnStartSeq: async () => await resolveOpenTurnStartSeq({ token: credentials.token, sessionId }),
    });
    if (native) return { kind: 'native', metadata: native.metadata };
    if (agentId !== 'customAcp') {
      return fail('unsupported', 'The agent\'s own history of this chat is not available on this computer, so it cannot go back to an earlier message.');
    }
  } catch (error) {
    if (!isProviderNativeForkPointUnavailableError(error)) throw error;
    if (error.reason !== 'nothing_before') return fail(error.reason, POINT_UNAVAILABLE_MESSAGES[error.reason]);
  }

  // The agent itself holds nothing from before this message, but the chat does.
  const brief = await buildSessionAgentTransitionActivationBrief({
    credentials,
    sessionId,
    sourceAgentId: agentId,
    targetAgentId: agentId,
    workspacePath: directory,
    departingAgentCurrentView: null,
    transcriptHeadSeqInclusive: userMessageSeq - 1,
  });
  if (brief.status === 'unavailable') return fail('context_unavailable', 'The earlier part of this chat could not be read. Try again.');
  if (brief.status !== 'seeded') return { kind: 'fresh' };
  return {
    kind: 'seed',
    seed: {
      v: 1,
      seedText: brief.seedDraft,
      sourceSessionId: sessionId,
      sourceCutoffSeqInclusive: brief.sourceCutoffSeqInclusive,
      createdAtMs: Date.now(),
    },
  };
}
