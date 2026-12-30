import { readSessionRollbackRangesV1FromMetadata } from '@happier-dev/protocol';

import type { ProviderNativeForkParams } from '@/backends/forking/providerNativeForkHandler';
import { decryptTranscriptRows } from '@/session/replay/decryptTranscriptRows';
import {
  fetchEncryptedTranscriptMessagesPage,
  MAX_TRANSCRIPT_MESSAGES_PAGE_SIZE,
} from '@/session/replay/fetchEncryptedTranscriptMessages';
import { resolveSessionEncryptionContextFromCredentials } from '@/session/transport/encryption/sessionEncryptionContext';

export type HappierUserMessage = Readonly<{ seq: number; text: string }>;

function readText(content: unknown): string | null {
  const text = content && typeof content === 'object' ? (content as { text?: unknown }).text : null;
  return typeof text === 'string' ? text : null;
}

/** Every message of the user still in the conversation around one row, oldest first. */
export async function readUserMessagesAround(
  fork: Pick<ProviderNativeForkParams, 'credentials' | 'parentSessionId' | 'parentRawSession' | 'parentMetadata' | 'targetSeqInclusive' | 'signal'>,
): Promise<Readonly<{ upToTarget: readonly HappierUserMessage[]; after: readonly HappierUserMessage[] }>> {
  const ctx = resolveSessionEncryptionContextFromCredentials(fork.credentials, fork.parentRawSession);
  const removed = readSessionRollbackRangesV1FromMetadata(fork.parentMetadata)?.ranges ?? [];
  const page = async (range: Readonly<{ beforeSeq: number } | { afterSeq: number }>) => {
    const result = await fetchEncryptedTranscriptMessagesPage({
      token: fork.credentials.token, sessionId: fork.parentSessionId, limit: MAX_TRANSCRIPT_MESSAGES_PAGE_SIZE, scope: 'main', ...range,
      ...(fork.signal ? { signal: fork.signal } : {}),
    });
    const messages = decryptTranscriptRows({ ctx, rows: result.messages })
      .filter((row) => row.role === 'user'
        && !removed.some((item) => row.seq >= item.startSeqInclusive && row.seq <= item.endSeqInclusive))
      .flatMap((row) => {
        const text = readText(row.content);
        return text === null ? [] : [{ seq: row.seq, text }];
      });
    return { result, messages };
  };

  const upToTarget: HappierUserMessage[] = [];
  for (let beforeSeq: number | null = fork.targetSeqInclusive + 1; beforeSeq !== null && upToTarget.length < 2;) {
    const { result, messages } = await page({ beforeSeq });
    upToTarget.push(...messages);
    beforeSeq = result.hasMore && result.nextBeforeSeq !== null && result.nextBeforeSeq < beforeSeq ? result.nextBeforeSeq : null;
  }
  const after: HappierUserMessage[] = [];
  for (let afterSeq: number | null = fork.targetSeqInclusive; afterSeq !== null;) {
    const { result, messages } = await page({ afterSeq });
    after.push(...messages);
    afterSeq = result.hasMore && result.nextAfterSeq !== null && result.nextAfterSeq > afterSeq ? result.nextAfterSeq : null;
  }
  const bySeq = (a: HappierUserMessage, b: HappierUserMessage) => a.seq - b.seq;
  return { upToTarget: upToTarget.sort(bySeq), after: after.sort(bySeq) };
}
