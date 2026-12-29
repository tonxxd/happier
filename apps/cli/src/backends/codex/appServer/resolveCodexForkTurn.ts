import type { SessionTurnV1 } from '@happier-dev/protocol';

import { ProviderNativeForkPointUnavailableError } from '@/backends/forking/providerNativeForkHandler';

import type { CodexForkCut } from './nativeFork';

/**
 * Finds the Codex turn at which a child forked from one Happier message ends. Codex
 * can only stop between turns: a reply brings the rest of its turn along, and a
 * message of the user is left out together with the turn it started.
 */
export function resolveCodexForkTurn(params: Readonly<{
  turns: readonly SessionTurnV1[];
  targetSeqInclusive: number;
  targetRole: 'user' | 'agent' | null | undefined;
}>): Readonly<{ cut: CodexForkCut; parentCutoffSeqInclusive?: number }> {
  const seq = params.targetSeqInclusive;
  const turns = params.turns.filter((turn) => turn.rollback?.state !== 'rolled_back');
  if (params.targetRole === 'user') {
    const turn = turns.find(({ transcriptAnchors }) => transcriptAnchors?.startUserMessageSeq === seq);
    if (turn?.providerTurnId) return { cut: { position: 'before', turnId: turn.providerTurnId } };
    const joined = turns.some(({ transcriptAnchors }) => transcriptAnchors?.userMessageSeqs?.includes(seq));
    throw new ProviderNativeForkPointUnavailableError(!turn && joined ? 'sent_during_turn' : 'not_in_history');
  }

  const turn = turns.find(({ transcriptAnchors: anchors }) => {
    const start = anchors?.startUserMessageSeq ?? anchors?.startSeqInclusive;
    return start !== undefined && start <= seq && (anchors?.endSeqInclusive ?? Infinity) >= seq;
  });
  if (turn?.status === 'in_progress') throw new ProviderNativeForkPointUnavailableError('in_progress');
  const end = turn?.transcriptAnchors?.endSeqInclusive;
  if (params.targetRole !== 'agent' || !turn?.providerTurnId || typeof end !== 'number') {
    throw new ProviderNativeForkPointUnavailableError('not_in_history');
  }
  return { cut: { position: 'through', turnId: turn.providerTurnId }, parentCutoffSeqInclusive: end };
}
