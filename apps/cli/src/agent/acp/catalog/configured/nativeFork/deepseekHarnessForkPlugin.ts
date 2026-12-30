/**
 * DeepSeek Harness keeps its conversations as event logs and can branch one at any event, but
 * offers that only inside its own process: ACP has no `session/fork` there. Its CLI does load
 * plugins through `--patch`, so the branch is made by this one, in a short-lived harness that
 * opens the same store, never sends a prompt and exits.
 *
 * The source is text because the service ships as one binary, without files of its own.
 */

export const DEEPSEEK_HARNESS_FORK_REQUEST_ENV_KEY = 'HAPPIER_HARNESS_FORK_REQUEST';

export type DeepSeekHarnessForkCut =
  | Readonly<{ kind: 'latest' }>
  | Readonly<{
      /** Before the user's message, or after the turn it started. */
      kind: 'before' | 'through';
      /** The message, followed by every later message of the user, oldest first. */
      texts: readonly string[];
      /** What the user sent just before it, to recognise messages delivered as one prompt. */
      previousText: string | null;
    }>;

export type DeepSeekHarnessForkRequest = Readonly<{
  sessionId: string;
  childSessionId: string;
  cut: DeepSeekHarnessForkCut;
  resultPath: string;
}>;

export type DeepSeekHarnessForkResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: 'nothing_before' | 'not_in_history' | 'in_progress' | 'sent_during_turn' | 'no_completed_turn' }>
  | Readonly<{ ok: false; reason: 'failed'; message: string }>;

export const DEEPSEEK_HARNESS_FORK_PLUGIN_SOURCE = String.raw`
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

export const name = 'happier-session-fork'
// Without its store, sessionData already answers, but knows no conversation yet.
export const inject = ['sessionData', 'sessionPersistence']

const isUserPrompt = (event) => event.type === 'user/message' && event.data?.source?.kind === 'user'
const textOf = (event) => (event.data?.content ?? []).map((part) => part?.text ?? '').join('').trimEnd()
const isSnapshot = (event) => event.type === 'user/message' && event.data?.source?.form === 'snapshot'
const endsTail = (event) => event.type === 'turn/start' || event.type === 'step/start'
  || event.type === 'agent/inbox/spliced' || (event.type === 'user/message' && event.surfaceOp === 'append')

/** Events between turns, such as a changed setting, belong to the turn before them. */
function throughTail(stored, from) {
  let last = from
  for (const next of stored.slice(stored.indexOf(from) + 1)) {
    if (endsTail(next)) break
    last = next
  }
  return last.seq
}

/** Walks back from the newest prompt, so that equal messages are told apart by their order. */
export function findPrompt(stored, cut) {
  const prompts = stored.filter(isUserPrompt)
  let index = prompts.length - 1
  let rest = index >= 0 ? textOf(prompts[index]) : ''
  let found = null
  for (let i = cut.texts.length - 1; i >= 0; i -= 1) {
    const text = cut.texts[i].trim()
    if (!text) continue
    let at = index
    let left = rest
    while (at >= 0 && !left.endsWith(text)) {
      at -= 1
      left = at >= 0 ? textOf(prompts[at]) : ''
    }
    // A message that never reached the agent leaves the position as it was.
    if (at < 0) continue
    index = at
    rest = left.slice(0, left.length - text.length).trimEnd()
    if (i === 0) found = { event: prompts[at], before: rest }
  }
  return found
}

export function resolveCut(stored, cut) {
  if (cut.kind === 'latest') {
    const end = stored.findLast((event) => event.type === 'turn/end')
    return end ? { at: throughTail(stored, end) } : { reason: 'no_completed_turn' }
  }
  const prompt = findPrompt(stored, cut)
  if (!prompt) return { reason: 'not_in_history' }
  const position = stored.indexOf(prompt.event)
  if (cut.kind === 'through') {
    const end = stored.slice(position).find((event) => event.type === 'turn/end')
    return end ? { at: throughTail(stored, end) } : { reason: 'in_progress' }
  }
  const previous = cut.previousText?.trim()
  if (previous && prompt.before.endsWith(previous)) return { reason: 'sent_during_turn' }
  const before = stored.slice(0, position)
  const turn = before.findLastIndex((event) => event.type === 'turn/start')
  if (turn < 0 || before.slice(turn).some((event) => event.type === 'turn/end')) return { reason: 'not_in_history' }
  const step = before.findLastIndex((event, i) => i > turn && event.type === 'step/start')
  const sameStep = step < 0 ? [] : before.slice(step + 1).filter((event) => !isSnapshot(event))
  if (sameStep.some((event) => event.type === 'user/message')) return { at: sameStep.at(-1).seq }
  const finishedStep = step < 0 ? undefined : before.slice(turn, step).findLast((event) => event.type === 'step/end')
  const completed = finishedStep ?? before.slice(0, turn).findLast((event) => event.type === 'turn/end')
  return completed ? { at: throughTail(stored, completed) } : { reason: 'nothing_before' }
}

export async function fork(sessionData, request) {
  const source = await sessionData.open(request.sessionId, { mode: 'read' })
  try {
    // Only a read-only snapshot has this count. The original conversation is never opened for writing.
    if (!Number.isInteger(source.persistedEventCount)) throw new Error('DeepSeek Harness did not open the conversation read-only.')
    // Reading a conversation closes its unfinished turn in memory only. That end never happened.
    const stored = source.snapshotEvents().slice(0, source.persistedEventCount)
    const cut = resolveCut(stored, request.cut)
    if (cut.reason) return { ok: false, reason: cut.reason }
    const child = await source.fork(request.childSessionId, { at: cut.at })
    await child.close()
    return { ok: true }
  } finally {
    await source.close?.()
  }
}

export function apply(ctx) {
  const request = JSON.parse(readFileSync(process.env.${DEEPSEEK_HARNESS_FORK_REQUEST_ENV_KEY}, 'utf8'))
  const finish = (result) => {
    writeFileSync(request.resultPath + '.partial', JSON.stringify(result), { mode: 0o600 })
    renameSync(request.resultPath + '.partial', request.resultPath)
    process.exit(0)
  }
  void fork(ctx.sessionData, request)
    .then(finish, (error) => finish({ ok: false, reason: 'failed', message: String(error?.message ?? error) }))
}
`;
