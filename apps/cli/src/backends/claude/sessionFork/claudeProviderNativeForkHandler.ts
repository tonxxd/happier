import {
  isProviderNativeForkPointUnavailableError,
  ProviderNativeForkFailedBeforeDispatchError,
  type ProviderNativeForkHandler,
} from '@/backends/forking/providerNativeForkHandler';
import { resolveClaudeConfigDirEnvOverlay } from '@/backends/claude/utils/resolveClaudeConfigDirEnvOverlay';
import { shouldResolveConnectedServiceAuthForSpawn } from '@/daemon/connectedServices/shouldResolveConnectedServiceAuthForSpawn';
import { logger } from '@/utils/logger';

import { forkClaudeTranscript, readClaudeTranscriptRows } from './forkClaudeTranscript';
import { readClaudeForkPoint } from './readClaudeForkPoint';
import { resolveClaudeForkMessageId } from './resolveClaudeForkMessageId';
import { readClaudeForkSessionId, resolveClaudeForkProjectDir, resolveClaudeForkSource } from './resolveClaudeForkSource';

export const claudeProviderNativeForkHandler: ProviderNativeForkHandler = async (params) => {
  const skip = (reason: string): null => {
    logger.debug('[ClaudeNativeFork] native fork is unavailable', { parentSessionId: params.parentSessionId, reason });
    return null;
  };
  if (!readClaudeForkSessionId(params.parentMetadata)) return skip('claude_session_id_missing');

  const isDirect = Boolean(params.parentMetadata.directSessionV1);
  const usesConnectedAccount = shouldResolveConnectedServiceAuthForSpawn({
    connectedServices: params.parentMetadata.connectedServices,
  });
  try {
    const env = await params.resolveParentProcessEnv();
    params.signal?.throwIfAborted();
    const source = await resolveClaudeForkSource({ metadata: params.parentMetadata, env, usesConnectedAccount });
    if (!source) return skip('claude_transcript_missing');

    const rows = await readClaudeTranscriptRows(source.transcriptPath);
    const messageId = params.forkPoint.type === 'seq' ? await resolveClaudeForkMessageId({ fork: params, rows }) : null;
    const point = readClaudeForkPoint(rows);
    if (!messageId && !point.lastSettledUuid) return skip('no_completed_turn');

    // Only a turn that is really running is left out. One that was cut short stays, as it
    // does when the parent itself is resumed. A direct child shows exactly what was copied,
    // so it needs no matching position in the parent's Happier history.
    const openTurnStartSeq = !messageId && point.endsInsideTurn ? await params.resolveOpenTurnStartSeq() : null;
    const excludesOpenTurn = !messageId && point.endsInsideTurn && (isDirect || openTurnStartSeq !== null);
    const upToMessageId = messageId ?? (excludesOpenTurn ? point.lastSettledUuid : null);
    params.signal?.throwIfAborted();

    const child = await forkClaudeTranscript({
      claudeSessionId: source.claudeSessionId,
      rows,
      directory: params.directory,
      targetProjectDir: await resolveClaudeForkProjectDir(source),
      ...(upToMessageId ? { upToMessageId } : {}),
      ...(params.childTitle ? { title: params.childTitle } : {}),
      ...(params.replacesParent ? { keepRowIds: true } : {}),
    });
    const machineId = typeof params.parentMetadata.machineId === 'string' ? params.parentMetadata.machineId.trim() : '';
    logger.debug('[ClaudeNativeFork] native fork succeeded', {
      parentSessionId: params.parentSessionId, usesConnectedAccount, isDirect, excludesOpenTurn, fromMessage: Boolean(messageId),
    });
    return {
      vendorSessionId: child.claudeSessionId,
      spawn: {
        resume: child.claudeSessionId,
        ...(usesConnectedAccount ? {} : {
          environmentVariables: source.pinConfigDir
            ? { CLAUDE_CONFIG_DIR: source.configDir }
            : resolveClaudeConfigDirEnvOverlay(env),
        }),
      },
      metadata: {
        claudeSessionId: child.claudeSessionId,
        claudeTranscriptPath: child.transcriptPath,
        ...(isDirect && machineId ? {
          directSessionV1: {
            v: 1,
            providerId: 'claude',
            machineId,
            remoteSessionId: child.claudeSessionId,
            source: { kind: 'claudeConfig', configDir: source.configDir, projectId: source.projectId },
            linkedAtMs: Date.now(),
          },
        } : {}),
      },
      ...(excludesOpenTurn && openTurnStartSeq !== null
        ? { parentCutoffSeqInclusive: Math.max(0, openTurnStartSeq - 1) }
        : {}),
      providerHint: { providerId: params.agentId, vendorSessionId: child.claudeSessionId },
    };
  } catch (error) {
    if (params.signal?.aborted || isProviderNativeForkPointUnavailableError(error)) throw error;
    // The new transcript appears in one step at the very end, so a failure leaves nothing behind.
    throw new ProviderNativeForkFailedBeforeDispatchError(error instanceof Error ? error : new Error(String(error)));
  }
};
