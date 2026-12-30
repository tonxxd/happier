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

const FORK_POINT_UNAVAILABLE_MESSAGES = {
  nothing_before: 'There is nothing before this message to fork. Start a new session instead.',
  not_in_history: 'This message was not found in the agent\'s own history on this computer, so a native fork cannot start here. Use a replay fork instead.',
  in_progress: 'This reply is not finished yet. Fork it when the agent is done.',
  sent_during_turn: 'This message was sent while the agent was working, and the agent cannot fork in the middle of its work. Fork from another message, or use a replay fork.',
  agent_outdated: 'The installed version of this agent cannot fork from an earlier message. Update the agent, or use a replay fork.',
} as const;

export type ProviderNativeForkPointUnavailableReason = keyof typeof FORK_POINT_UNAVAILABLE_MESSAGES;

/** The agent forks natively, but not from this message. Nothing was created. */
export class ProviderNativeForkPointUnavailableError extends Error {
  constructor(readonly reason: ProviderNativeForkPointUnavailableReason) {
    super(FORK_POINT_UNAVAILABLE_MESSAGES[reason]);
    this.name = 'ProviderNativeForkPointUnavailableError';
  }
}

export function isProviderNativeForkPointUnavailableError(
  error: unknown,
): error is ProviderNativeForkPointUnavailableError {
  return error instanceof ProviderNativeForkPointUnavailableError;
}

export type ProviderNativeForkPoint = { type: 'latest' } | { type: 'seq'; upToSeqInclusive: number };

export type ProviderNativeForkDispatchResult = Readonly<{
  vendorSessionId: string;
  spawn: Partial<SpawnSessionOptions>;
  metadata: Record<string, unknown>;
  /**
   * The last parent row the child knows about, when that is not the admitted fork point:
   * earlier when a turn still in progress was left out of the child, later when the agent
   * can only stop at the end of the turn that holds the chosen message.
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
  /** Who wrote the message a `seq` fork point names. A user's own message is left out of the child. */
  targetRole?: 'user' | 'agent' | null;
  /** The copy takes the parent's place in the same chat, so it keeps the parent's message ids. */
  replacesParent?: boolean;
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
