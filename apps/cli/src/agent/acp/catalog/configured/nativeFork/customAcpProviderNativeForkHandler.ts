import { buildCustomAcpSessionControlV1, readCustomAcpSessionControlV1 } from '@happier-dev/agents';

import {
  ProviderNativeForkFailedBeforeDispatchError,
  ProviderNativeForkPointUnavailableError,
  type ProviderNativeForkHandler,
} from '@/backends/forking/providerNativeForkHandler';
import { logger } from '@/ui/logger';

import type { DeepSeekHarnessForkCut } from './deepseekHarnessForkPlugin';
import { readUserMessagesAround } from './readUserMessagesAround';
import { resolveConfiguredAcpLaunchForSession } from './resolveConfiguredAcpLaunchForSession';
import { runDeepSeekHarnessFork } from './runDeepSeekHarnessFork';

type ResolvedCut = Readonly<{ cut: DeepSeekHarnessForkCut; parentCutoffSeqInclusive?: number }>;

async function resolveCut(params: Parameters<ProviderNativeForkHandler>[0]): Promise<ResolvedCut> {
  if (params.forkPoint.type === 'latest') {
    const openTurnStartSeq = await params.resolveOpenTurnStartSeq();
    return {
      cut: { kind: 'latest' },
      ...(openTurnStartSeq !== null ? { parentCutoffSeqInclusive: Math.max(0, openTurnStartSeq - 1) } : {}),
    };
  }
  const { upToTarget, after } = await readUserMessagesAround(params);
  const message = upToTarget.at(-1);
  if (!message || !params.targetRole || (params.targetRole === 'user' && message.seq !== params.targetSeqInclusive)) {
    throw new ProviderNativeForkPointUnavailableError('not_in_history');
  }
  const next = after[0];
  return {
    cut: {
      kind: params.targetRole === 'user' ? 'before' : 'through',
      texts: [message, ...after].map(({ text }) => text),
      previousText: upToTarget.at(-2)?.text ?? null,
    },
    // The harness only stops between turns, so a reply brings the rest of its turn along.
    ...(params.targetRole === 'agent' && next ? { parentCutoffSeqInclusive: next.seq - 1 } : {}),
  };
}

/**
 * Branches the conversation of a custom ACP agent whose handshake identified it as one Happier
 * knows how to branch. Every other custom agent returns null and keeps the replay fork.
 */
export const customAcpProviderNativeForkHandler: ProviderNativeForkHandler = async (params) => {
  const control = readCustomAcpSessionControlV1(params.parentMetadata);
  if (control?.nativeFork !== 'deepseek-harness') return null;

  const { cut, parentCutoffSeqInclusive } = await resolveCut(params);
  params.signal?.throwIfAborted();
  let outcome: Awaited<ReturnType<typeof runDeepSeekHarnessFork>>;
  try {
    const launch = await resolveConfiguredAcpLaunchForSession({
      metadata: params.parentMetadata, credentials: params.credentials, processEnv: await params.resolveParentProcessEnv(),
    });
    if (!launch) return null;
    outcome = await runDeepSeekHarnessFork({
      ...launch, cwd: params.directory, sessionId: control.sessionId, cut, ...(params.signal ? { signal: params.signal } : {}),
    });
  } catch (error) {
    if (params.signal?.aborted) throw error;
    throw new ProviderNativeForkFailedBeforeDispatchError(error instanceof Error ? error : new Error(String(error)));
  }

  const { result, childSessionId } = outcome;
  if (!result.ok) {
    logger.debug('[CustomAcpNativeFork] no native fork', { parentSessionId: params.parentSessionId, reason: result.reason });
    if (result.reason === 'no_completed_turn') return null;
    if (result.reason === 'failed') throw new ProviderNativeForkFailedBeforeDispatchError(new Error(result.message));
    throw new ProviderNativeForkPointUnavailableError(result.reason);
  }
  return {
    vendorSessionId: childSessionId,
    spawn: { resume: childSessionId, resumeProvenByFork: true },
    metadata: {
      customAcpSessionId: childSessionId,
      customAcpSessionControlV1: buildCustomAcpSessionControlV1({ ...control, sessionId: childSessionId }),
    },
    ...(parentCutoffSeqInclusive !== undefined ? { parentCutoffSeqInclusive } : {}),
    providerHint: { providerId: params.agentId, vendorSessionId: childSessionId },
  };
};
