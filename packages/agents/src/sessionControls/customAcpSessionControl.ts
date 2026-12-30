/**
 * What the agent behind a configured ACP backend proved it can do with the conversation this
 * Session is bound to. The runner writes it after the ACP handshake, so it is evidence about the
 * running agent and not a user setting.
 */
export const CUSTOM_ACP_SESSION_CONTROL_METADATA_KEY = 'customAcpSessionControlV1';

/** Agents whose stored conversations Happier can branch itself, because ACP offers no way to. */
export type CustomAcpNativeForkKind = 'deepseek-harness';

/** Programs Happier can start in place of the custom agent's own. Each keeps its own conversations. */
export type CustomAcpHarness = 'opencode';

export type CustomAcpSessionControlV1 = Readonly<{
  v: 1;
  /** The conversation this evidence is about. Evidence for another one says nothing. */
  sessionId: string;
  /** The agent reopens this conversation by its id. */
  resume: boolean;
  nativeFork?: CustomAcpNativeForkKind;
  /** The program that holds this conversation. Absent: the custom agent's own. */
  harness?: CustomAcpHarness;
}>;

const NATIVE_FORK_KIND_BY_ACP_AGENT_NAME: Readonly<Record<string, CustomAcpNativeForkKind>> = {
  'deepseek-harness-acp': 'deepseek-harness',
};

export function resolveCustomAcpNativeForkKind(agentName: string | null | undefined): CustomAcpNativeForkKind | null {
  return (agentName && Object.hasOwn(NATIVE_FORK_KIND_BY_ACP_AGENT_NAME, agentName)
    ? NATIVE_FORK_KIND_BY_ACP_AGENT_NAME[agentName]
    : null) ?? null;
}

export function buildCustomAcpSessionControlV1(params: Readonly<{
  sessionId: string;
  resume: boolean;
  nativeFork?: CustomAcpNativeForkKind | null;
  harness?: CustomAcpHarness | null;
}>): CustomAcpSessionControlV1 {
  return {
    v: 1,
    sessionId: params.sessionId,
    resume: params.resume,
    ...(params.nativeFork ? { nativeFork: params.nativeFork } : {}),
    ...(params.harness ? { harness: params.harness } : {}),
  };
}

/** The evidence for the conversation the Session is bound to now, or null. */
export function readCustomAcpSessionControlV1(metadata: unknown): CustomAcpSessionControlV1 | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const record = metadata as Record<string, unknown>;
  const raw = record[CUSTOM_ACP_SESSION_CONTROL_METADATA_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const control = raw as Record<string, unknown>;
  const boundSessionId = typeof record.customAcpSessionId === 'string' ? record.customAcpSessionId.trim() : '';
  if (control.v !== 1 || !boundSessionId || control.sessionId !== boundSessionId) return null;
  return buildCustomAcpSessionControlV1({
    sessionId: boundSessionId,
    resume: control.resume === true,
    nativeFork: control.nativeFork === 'deepseek-harness' ? control.nativeFork : null,
    harness: control.harness === 'opencode' ? control.harness : null,
  });
}
