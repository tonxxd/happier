import type { Credentials } from '@/persistence';
import type { SpawnSessionOptions } from '@/rpc/handlers/registerSessionHandlers';

export class ProviderNativeForkIndeterminateError extends Error {
  constructor() {
    super('The native fork may have completed. Check for a new session before retrying.');
    this.name = 'ProviderNativeForkIndeterminateError';
  }
}

export function isProviderNativeForkIndeterminateError(error: unknown): error is ProviderNativeForkIndeterminateError {
  return error instanceof ProviderNativeForkIndeterminateError;
}

export class ProviderNativeForkFailedBeforeDispatchError extends Error {
  constructor(cause: Error) {
    super(cause.message, { cause });
    this.name = 'ProviderNativeForkFailedBeforeDispatchError';
  }
}

export function isProviderNativeForkFailedBeforeDispatchError(
  error: unknown,
): error is ProviderNativeForkFailedBeforeDispatchError {
  return error instanceof ProviderNativeForkFailedBeforeDispatchError;
}

export type ProviderNativeForkPoint = { type: 'latest' } | { type: 'seq'; upToSeqInclusive: number };

export type ProviderNativeForkDispatchResult = Readonly<{
  vendorSessionId: string;
  spawn: Partial<SpawnSessionOptions>;
  metadata: Record<string, unknown>;
  /**
   * The last parent row the child knows about, when that is earlier than the admitted
   * fork point because a turn still in progress was left out of the child.
   */
  parentCutoffSeqInclusive?: number;
  providerHint: {
    providerId: string;
    backendMode?: string;
    vendorSessionId: string;
  };
}>;

export type ProviderNativeForkParams = Readonly<{
  credentials: Credentials;
  agentId: string;
  parentSessionId: string;
  parentRawSession: Readonly<{ encryptionMode?: unknown; dataEncryptionKey?: unknown; metadata?: unknown }>;
  parentMetadata: Record<string, unknown>;
  directory: string;
  forkPoint: ProviderNativeForkPoint;
  targetSeqInclusive: number;
  /** The child's Happier title, for providers that keep a title of their own. */
  childTitle?: string;
  /**
   * The environment the parent's own launch resolves to. A connected account's home and
   * credentials come from the daemon owner, never from the daemon's process environment.
   */
  resolveParentProcessEnv: () => Promise<NodeJS.ProcessEnv>;
  /** Where the parent's running turn starts in its Happier history, or null when none is running. */
  resolveOpenTurnStartSeq: () => Promise<number | null>;
  signal?: AbortSignal;
}>;

export type ProviderNativeForkHandler = (
  params: ProviderNativeForkParams,
) => Promise<ProviderNativeForkDispatchResult | null>;
