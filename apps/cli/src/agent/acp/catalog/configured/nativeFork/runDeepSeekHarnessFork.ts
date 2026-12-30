import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { MODEL_ROUTE_TOKEN_ENV_KEY, MODEL_ROUTE_URL_ENV_KEY } from '@happier-dev/protocol';
import spawn from 'cross-spawn';

import { logger } from '@/ui/logger';

import {
  DEEPSEEK_HARNESS_FORK_PLUGIN_SOURCE,
  DEEPSEEK_HARNESS_FORK_REQUEST_ENV_KEY,
  type DeepSeekHarnessForkCut,
  type DeepSeekHarnessForkRequest,
  type DeepSeekHarnessForkResult,
} from './deepseekHarnessForkPlugin';

const FORK_TIMEOUT_MS = 60_000;

/**
 * An agent behind a model route refuses to start without an address. Copying a conversation calls no
 * model, so no route is opened for it: the address leads nowhere and the token opens nothing.
 */
const UNUSED_MODEL_ROUTE_ENV = {
  [MODEL_ROUTE_URL_ENV_KEY]: 'http://127.0.0.1:9/v1',
  [MODEL_ROUTE_TOKEN_ENV_KEY]: 'unused',
};

async function runToExit(params: Readonly<{
  command: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    // The harness serves ACP on stdin and leaves when that closes, so it stays open until the plugin ends the process.
    const child = spawn(params.command, [...params.args], {
      cwd: params.cwd, env: params.env, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true,
    });
    let output = '';
    child.stderr?.on('data', (chunk) => { output = `${output}${String(chunk)}`.slice(-4_000); });
    child.stdin?.on('error', () => {});
    const stop = () => { child.kill('SIGKILL'); };
    const timer = setTimeout(stop, FORK_TIMEOUT_MS);
    params.signal?.addEventListener('abort', stop, { once: true });
    const settle = (error?: Error) => {
      clearTimeout(timer);
      params.signal?.removeEventListener('abort', stop);
      if (error) reject(error);
      else resolve();
    };
    child.once('error', settle);
    child.once('exit', (code) => {
      if (code !== 0) logger.debug('[DeepSeekHarnessFork] the harness stopped early', { code, output });
      settle();
    });
  });
}

/** Branches one stored conversation of DeepSeek Harness. No prompt is sent and no model is called. */
export async function runDeepSeekHarnessFork(params: Readonly<{
  command: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  sessionId: string;
  cut: DeepSeekHarnessForkCut;
  signal?: AbortSignal;
}>): Promise<Readonly<{ result: DeepSeekHarnessForkResult; childSessionId: string }>> {
  const childSessionId = randomUUID();
  const dir = await mkdtemp(join(tmpdir(), 'happier-harness-fork-'));
  try {
    const pluginPath = join(dir, 'plugin.mjs');
    const patchPath = join(dir, 'fork.patch.yml');
    const requestPath = join(dir, 'request.json');
    const resultPath = join(dir, 'result.json');
    const request: DeepSeekHarnessForkRequest = { sessionId: params.sessionId, childSessionId, cut: params.cut, resultPath };
    await Promise.all([
      writeFile(pluginPath, DEEPSEEK_HARNESS_FORK_PLUGIN_SOURCE, { mode: 0o600 }),
      writeFile(patchPath, `- insert:\n    - id: happier-session-fork\n      name: ${JSON.stringify(pathToFileURL(pluginPath).href)}\n`, { mode: 0o600 }),
      writeFile(requestPath, JSON.stringify(request), { mode: 0o600 }),
    ]);
    await runToExit({
      command: params.command,
      args: [...params.args, '--patch', patchPath],
      cwd: params.cwd,
      env: { ...UNUSED_MODEL_ROUTE_ENV, ...params.env, [DEEPSEEK_HARNESS_FORK_REQUEST_ENV_KEY]: requestPath },
      ...(params.signal ? { signal: params.signal } : {}),
    });
    params.signal?.throwIfAborted();
    const raw = await readFile(resultPath, 'utf8').catch(() => null);
    return {
      childSessionId,
      result: raw === null
        ? { ok: false, reason: 'failed', message: 'DeepSeek Harness did not start, so the conversation could not be copied.' }
        : JSON.parse(raw) as DeepSeekHarnessForkResult,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
