import { fetchSessionTurnsProjection } from '@/session/transport/http/sessionsHttp';

/** Where the Session's running turn starts in its history, or null when no turn is running. */
export async function resolveOpenTurnStartSeq(params: Readonly<{
  token: string;
  sessionId: string;
  signal?: AbortSignal;
}>): Promise<number | null> {
  const projection = await fetchSessionTurnsProjection(params);
  const latest = projection?.turns.find((turn) => turn.turnId === projection.latestTurnId);
  if (latest?.status !== 'in_progress') return null;
  const starts = [latest.transcriptAnchors?.startUserMessageSeq, latest.transcriptAnchors?.startSeqInclusive]
    .filter((seq): seq is number => typeof seq === 'number' && Number.isFinite(seq) && seq > 0);
  return starts.length > 0 ? Math.min(...starts) : null;
}
