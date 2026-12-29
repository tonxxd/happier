import { logger as defaultLogger } from '@/utils/logger';
import type { ProviderNativeForkPointUnavailableReason } from '@/backends/forking/providerNativeForkHandler';
import { reconcileCodexResumeRolloutPath } from '../connectedServices/reconcileCodexResumeRolloutPath';

import { isCodexAppServerDefinitiveMethodNotFoundError } from './appServerCompatibility';
import { createCodexAppServerClient, type DisposableCodexAppServerClient } from './client/createCodexAppServerClient';
import { sanitizeCodexAppServerRpcDiagnosticString } from './client/codexAppServerRpcLogSanitizer';

type CodexAppServerThreadResponse = Readonly<{
  threadId?: unknown;
  id?: unknown;
  thread?: Readonly<{ id?: unknown; threadId?: unknown }> | null;
}>;

function readThreadId(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const response = value as CodexAppServerThreadResponse;
  const candidates = [response.threadId, response.id, response.thread?.threadId, response.thread?.id];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

type CodexAppServerNativeForkDiagnosticsLogger = Pick<typeof defaultLogger, 'debug'>;

function readErrorDiagnostic(error: unknown, redactedValues: readonly string[]): Readonly<{
  errorName: string;
  errorMessage: string;
  errorCode?: string | number;
}> {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : null;
  const rawErrorCode = record && (typeof record.code === 'string' || typeof record.code === 'number')
    ? record.code
    : undefined;
  const errorCode = typeof rawErrorCode === 'string'
    ? sanitizeCodexAppServerRpcDiagnosticString(rawErrorCode, { redactedValues })
    : rawErrorCode;
  if (error instanceof Error) {
    return {
      errorName: error.name || 'Error',
      errorMessage: sanitizeCodexAppServerRpcDiagnosticString(error.message, { redactedValues }),
      ...(errorCode !== undefined ? { errorCode } : {}),
    };
  }
  return {
    errorName: typeof error,
    errorMessage: sanitizeCodexAppServerRpcDiagnosticString(String(error), { redactedValues }),
    ...(errorCode !== undefined ? { errorCode } : {}),
  };
}

function readResponseDiagnostic(value: unknown): Readonly<{
  responseType: string;
  responseKeys?: string[];
}> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { responseType: value === null ? 'null' : typeof value };
  }
  return {
    responseType: 'object',
    responseKeys: Object.keys(value as Record<string, unknown>).slice(0, 12).sort(),
  };
}

function logNativeForkDiagnostic(
  logger: CodexAppServerNativeForkDiagnosticsLogger,
  message: string,
  details: Record<string, unknown>,
): void {
  try {
    logger.debug(message, details);
  } catch {
    // Diagnostics must never affect fork behavior.
  }
}

function buildBaseNativeForkDiagnostic(parentCodexSessionId: string): Readonly<{
  hasParentCodexSessionId: boolean;
}> {
  return {
    hasParentCodexSessionId: parentCodexSessionId.trim().length > 0,
  };
}

export type CodexAppServerNativeForkDeps = Readonly<{
  createClient?: typeof createCodexAppServerClient;
  logger?: CodexAppServerNativeForkDiagnosticsLogger;
}>;

export type CodexAppServerNativeForkOutcome =
  | Readonly<{ type: 'success'; vendorSessionId: string }>
  | Readonly<{ type: 'unsupported' }>
  /** Codex cannot fork at the requested turn. No new thread remains. */
  | Readonly<{ type: 'point_unavailable'; reason: ProviderNativeForkPointUnavailableReason }>
  | Readonly<{ type: 'failed_before_dispatch'; error: Error }>
  | Readonly<{ type: 'indeterminate_after_dispatch'; error: Error }>;

/** Where the child's history ends, by one of the parent's own turns. */
export type CodexForkCut = Readonly<{ position: 'through' | 'before'; turnId: string }>;

const TURN_PAGE_SIZE = 100;

/** Newest first, ids only: a long conversation is never loaded to find a turn in it. */
async function listTurnIds(
  client: DisposableCodexAppServerClient,
  params: Readonly<{ threadId: string; limit: number; cursor?: string; signal?: AbortSignal }>,
): Promise<Readonly<{ ids: readonly string[]; nextCursor: string | null }>> {
  const { signal, ...page } = params;
  const response = await client.request('thread/turns/list', { ...page, sortDirection: 'desc', itemsView: 'notLoaded' }, {
    timeoutMs: null,
    ...(signal ? { signal } : {}),
  }) as Readonly<{ data?: unknown; nextCursor?: unknown }> | null;
  const turns = Array.isArray(response?.data) ? response.data as ReadonlyArray<Readonly<{ id?: unknown }> | null> : [];
  return {
    ids: turns.map((turn) => String(turn?.id ?? '')),
    nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor ? response.nextCursor : null,
  };
}

async function resolveLastTurnId(
  client: DisposableCodexAppServerClient,
  params: Readonly<{ threadId: string; cut: CodexForkCut; signal?: AbortSignal }>,
): Promise<Readonly<{ turnId: string } | { reason: ProviderNativeForkPointUnavailableReason }>> {
  const { cut, ...thread } = params;
  if (cut.position === 'through') return { turnId: cut.turnId };
  let found = false;
  let cursor: string | null = null;
  do {
    const page = await listTurnIds(client, { ...thread, limit: TURN_PAGE_SIZE, ...(cursor ? { cursor } : {}) });
    for (const turnId of page.ids) {
      if (found) return { turnId };
      found = turnId === cut.turnId;
    }
    cursor = page.nextCursor;
  } while (cursor);
  return { reason: found ? 'nothing_before' : 'not_in_history' };
}

const isInvalidRequestError = (error: unknown): boolean => {
  const code = (error as Readonly<{ code?: unknown }> | null)?.code;
  return code === -32600 || code === -32602;
};

function toOutcomeError(error: unknown, fallbackMessage: string): Error {
  return error instanceof Error ? error : new Error(fallbackMessage);
}

export async function forkCodexAppServerConversationNative(
  params: Readonly<{
    directory: string;
    parentCodexSessionId: string;
    model?: string;
    /** Leave out to fork the whole conversation. */
    cut?: CodexForkCut;
    processEnv?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
  }>,
  deps: CodexAppServerNativeForkDeps = {},
): Promise<CodexAppServerNativeForkOutcome> {
  const parentCodexSessionId = typeof params.parentCodexSessionId === 'string'
    ? params.parentCodexSessionId.trim()
    : '';
  if (!parentCodexSessionId) return { type: 'unsupported' };

  const createClient = deps.createClient ?? createCodexAppServerClient;
  const diagnosticsLogger = deps.logger ?? defaultLogger;
  const baseDiagnostic = buildBaseNativeForkDiagnostic(parentCodexSessionId);
  let client: DisposableCodexAppServerClient | null = null;

  try {
    logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] creating app-server client', {
      ...baseDiagnostic,
      hasProcessEnv: Boolean(params.processEnv),
      hasCodexHome: typeof params.processEnv?.CODEX_HOME === 'string' && params.processEnv.CODEX_HOME.trim().length > 0,
    });
    try {
      client = await createClient({
        cwd: params.directory,
        processEnv: params.processEnv,
        ...(params.signal
          ? {
              // A tracked action operation owns cancellation. Do not turn a slow-but-live
              // provider initialization into a false fork failure at the generic startup limit.
              initializeRequestOptions: { signal: params.signal, timeoutMs: null },
            }
          : {}),
      });
    } catch (error) {
      if (params.signal?.aborted && error instanceof Error && error.name === 'AbortError') {
        throw error;
      }
      logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] failed to create app-server client', {
        ...baseDiagnostic,
        ...readErrorDiagnostic(error, [parentCodexSessionId]),
        fallbackResult: 'failed_before_dispatch',
      });
      return {
        type: 'failed_before_dispatch',
        error: toOutcomeError(error, 'Failed to initialize Codex app-server for native fork'),
      };
    }

    await reconcileCodexResumeRolloutPath({
      env: params.processEnv ?? process.env, vendorResumeId: parentCodexSessionId, cwd: params.directory,
      sqliteHome: await client.readRuntimeSqliteHome?.(params.signal ? { signal: params.signal } : undefined) ?? null,
    });
    params.signal?.throwIfAborted();
    const signalOption = params.signal ? { signal: params.signal } : {};
    let lastTurnId: string | null = null;
    if (params.cut) {
      try {
        const last = await resolveLastTurnId(client, { threadId: parentCodexSessionId, cut: params.cut, ...signalOption });
        if ('reason' in last) return { type: 'point_unavailable', reason: last.reason };
        lastTurnId = last.turnId;
      } catch (error) {
        if (params.signal?.aborted) throw error;
        if (isCodexAppServerDefinitiveMethodNotFoundError(error, 'thread/turns/list')) {
          return { type: 'point_unavailable', reason: 'agent_outdated' };
        }
        // Only a list was read, so nothing can have been created.
        return { type: 'failed_before_dispatch', error: toOutcomeError(error, 'Codex could not list its turns') };
      }
    }
    // The older method has no way to stop at a turn.
    const methods = lastTurnId ? ['thread/fork'] as const : ['thread/fork', 'conversation/fork'] as const;
    for (const method of methods) {
      logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] attempting method', {
        ...baseDiagnostic,
        method,
      });
      let response: unknown;
      try {
        response = await client.request(method, {
          threadId: parentCodexSessionId,
          persistExtendedHistory: true,
          ...(params.model ? { model: params.model } : {}),
          ...(method === 'thread/fork' ? { excludeTurns: true } : {}),
          ...(lastTurnId ? { lastTurnId } : {}),
        }, {
          timeoutMs: null,
          ...(params.signal ? { signal: params.signal } : {}),
        });
      } catch (error) {
        if (params.signal?.aborted && error instanceof Error && error.name === 'AbortError') {
          throw error;
        }
        const methodUnavailable = isCodexAppServerDefinitiveMethodNotFoundError(error, method);
        if (lastTurnId && (methodUnavailable || isInvalidRequestError(error))) {
          return { type: 'point_unavailable', reason: methodUnavailable ? 'agent_outdated' : 'not_in_history' };
        }
        const canTryAlias = method === 'thread/fork' && methodUnavailable;
        logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] method failed', {
          ...baseDiagnostic,
          method,
          ...readErrorDiagnostic(error, [parentCodexSessionId]),
          fallbackResult: canTryAlias
            ? 'try_alias_after_unsupported'
            : methodUnavailable
              ? 'native_fork_unsupported'
              : 'indeterminate_after_dispatch',
        });
        if (canTryAlias) continue;
        if (methodUnavailable) return { type: 'unsupported' };

        // client.request has already settled, but this error cannot prove the
        // provider did not receive the mutation. Do not attempt either alias
        // or replay from this path.
        return {
          type: 'indeterminate_after_dispatch',
          error: toOutcomeError(error, 'Codex app-server native fork request failed after dispatch'),
        };
      }

      const vendorSessionId = readThreadId(response);
      if (vendorSessionId) {
        if (lastTurnId) {
          // A Codex that predates `lastTurnId` ignores it and copies everything, so the result is
          // checked. A child that cannot be shown to end where it was asked to is not handed out.
          const newest = await listTurnIds(client, { threadId: vendorSessionId, limit: 1, ...signalOption }).catch(() => null);
          if (newest?.ids[0] !== lastTurnId) {
            await client.request('thread/archive', { threadId: vendorSessionId }, { timeoutMs: null }).catch((error) => {
              logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] failed to archive an unusable fork', {
                ...baseDiagnostic, ...readErrorDiagnostic(error, [parentCodexSessionId, vendorSessionId]),
              });
            });
            params.signal?.throwIfAborted();
            return { type: 'point_unavailable', reason: 'agent_outdated' };
          }
        }
        logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] method succeeded', {
          ...baseDiagnostic,
          method,
          hasForkedVendorSessionId: true,
          fallbackResult: 'native_fork_succeeded',
        });
        return { type: 'success', vendorSessionId };
      }
      logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] method returned no forked thread id', {
        ...baseDiagnostic,
        method,
        ...readResponseDiagnostic(response),
        fallbackResult: 'indeterminate_after_dispatch',
      });
      return {
        type: 'indeterminate_after_dispatch',
        error: new Error(`Codex app-server ${method} returned no forked thread id`),
      };
    }
    logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] exhausted native fork methods', {
      ...baseDiagnostic,
      fallbackResult: 'native_fork_unsupported',
    });
    return { type: 'unsupported' };
  } finally {
    await client?.dispose().catch((error) => {
      logNativeForkDiagnostic(diagnosticsLogger, '[CodexAppServerNativeFork] failed to dispose app-server client', {
        ...baseDiagnostic,
        ...readErrorDiagnostic(error, [parentCodexSessionId]),
      });
    });
  }
}
