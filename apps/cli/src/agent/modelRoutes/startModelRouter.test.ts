import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { withTempDir } from '@/testkit/fs/tempDir';

import { createModelRouteSwitchNotes } from './describeModelRouteSwitch';
import { createModelRouteHealth } from './modelRouteHealth';
import type { ResolvedModelRouteProvider } from './resolveModelRoute';
import { startModelRouter, type ModelRouteAnswer } from './startModelRouter';

// Providers are real HTTP servers on this computer: the network boundary, nothing inside it.
type Respond = (request: IncomingMessage, response: ServerResponse) => void;
type FakeProvider = Readonly<{ server: Server; config: ResolvedModelRouteProvider; requests: Array<{ body: Record<string, unknown>; authorization?: string }> }>;

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const event = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const delta = (value: Record<string, unknown>, finishReason: string | null = null) => event({ choices: [{ index: 0, delta: value, finish_reason: finishReason }] });
const openStream = (response: ServerResponse) => response.writeHead(200, { 'Content-Type': 'text/event-stream' });

const answers = (text: string): Respond => (_request, response) => {
  openStream(response).end(`${delta({ role: 'assistant', content: '' })}${delta({ content: text })}${delta({}, 'stop')}data: [DONE]\n\n`);
};
const status = (code: number): Respond => (_request, response) => { response.writeHead(code).end('{"error":{"message":"busy"}}'); };
const never: Respond = () => {};

async function fakeProvider(name: string, respond: Respond): Promise<FakeProvider> {
  const requests: FakeProvider['requests'] = [];
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; });
    request.on('end', () => {
      requests.push({ body: JSON.parse(raw), authorization: request.headers.authorization });
      respond(request, response);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return {
    server,
    requests,
    config: {
      id: name, name, apiKey: `key-${name}`, model: `model-${name}`, replyTimeoutMs: 300,
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    },
  };
}

async function route(dir: string, first: Respond, second: Respond) {
  const [a, b] = await Promise.all([fakeProvider('a', first), fakeProvider('b', second)]);
  const answersSeen: ModelRouteAnswer[] = [];
  const clock = { now: 1_000_000 };
  const router = await startModelRouter({
    providers: [a.config, b.config],
    health: createModelRouteHealth({ path: join(dir, 'health.json'), nowMs: () => clock.now }),
    onAnswer: (answer) => answersSeen.push(answer),
  });
  cleanups.push(router.close);
  const ask = async (body: Record<string, unknown> = {}) => {
    const response = await fetch(`${router.url}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${router.token}` },
      body: JSON.stringify({ model: 'route', stream: true, messages: [], ...body }),
    });
    const text = await response.text();
    return { status: response.status, content: [...text.matchAll(/"content":"([^"]+)"/g)].map((match) => match[1]).join('') };
  };
  return { a, b, ask, router, clock, answersSeen };
}

describe('startModelRouter', () => {
  it('uses the first provider while it works, with its own model and key', async () => withTempDir('model-route-', async (dir) => {
    const { a, b, ask } = await route(dir, answers('from a'), answers('from b'));
    expect(await ask()).toEqual({ status: 200, content: 'from a' });
    expect(a.requests[0]).toMatchObject({ authorization: 'Bearer key-a', body: { model: 'model-a' } });
    expect(b.requests).toHaveLength(0);
  }));

  const failures: Array<[string, Respond]> = [
    ['an error status', status(503)],
    ['a rate limit', status(429)],
    ['no reply at all', never],
    ['a stream that opens but never answers', (_request, response) => { openStream(response).write(`: ping\n\n${delta({ role: 'assistant', content: '' })}`); }],
    ['an error inside the stream', (_request, response) => { openStream(response).end(event({ error: { message: 'overloaded' } })); }],
    ['a dropped connection', (request) => { request.socket.destroy(); }],
  ];
  it.each(failures)('moves on after %s and then leaves that provider alone', async (_name, failing) => withTempDir('model-route-', async (dir) => {
    const { a, b, ask } = await route(dir, failing, answers('from b'));
    expect(await ask()).toEqual({ status: 200, content: 'from b' });
    expect(await ask()).toEqual({ status: 200, content: 'from b' });
    expect([a.requests.length, b.requests.length]).toEqual([1, 2]);
  }));

  it('goes back to the first provider once its rest is over', async () => withTempDir('model-route-', async (dir) => {
    let working = false;
    const { ask, clock } = await route(dir, (request, response) => (working ? answers('from a') : status(503))(request, response), answers('from b'));
    await ask();
    working = true;
    clock.now += 59_000;
    expect((await ask()).content).toBe('from b');
    clock.now += 2_000;
    expect((await ask()).content).toBe('from a');
  }));

  it('does not hold a rejected request against the provider', async () => withTempDir('model-route-', async (dir) => {
    const { a, ask } = await route(dir, status(400), answers('from b'));
    await ask();
    await ask();
    expect(a.requests).toHaveLength(2);
  }));

  it('breaks the connection when a reply is cut off, and sends the repeat elsewhere', async () => withTempDir('model-route-', async (dir) => {
    const { ask } = await route(dir, (_request, response) => {
      openStream(response).write(delta({ content: 'half' }));
      setTimeout(() => response.destroy(), 30);
    }, answers('from b'));
    await expect(ask()).rejects.toThrow();
    expect(await ask()).toEqual({ status: 200, content: 'from b' });
  }));

  it('still tries everyone when all are resting, and reports the last error', async () => withTempDir('model-route-', async (dir) => {
    const { a, b, ask } = await route(dir, status(503), status(429));
    expect((await ask()).status).toBe(429);
    expect((await ask()).status).toBe(429);
    expect([a.requests.length, b.requests.length]).toEqual([2, 2]);
  }));

  it('passes over a provider without a key, every time and without calling it unwell', async () => withTempDir('model-route-', async (dir) => {
    const [a, b] = await Promise.all([fakeProvider('a', answers('from a')), fakeProvider('b', answers('from b'))]);
    const seen: ModelRouteAnswer[] = [];
    const router = await startModelRouter({
      providers: [{ ...a.config, apiKey: null }, b.config],
      health: createModelRouteHealth({ path: join(dir, 'health.json') }),
      onAnswer: (answer) => seen.push(answer),
    });
    cleanups.push(router.close);
    for (let request = 0; request < 2; request += 1) {
      await (await fetch(`${router.url}/chat/completions`, {
        method: 'POST', headers: { Authorization: `Bearer ${router.token}` }, body: JSON.stringify({ stream: true, messages: [] }),
      })).text();
    }
    expect(a.requests).toHaveLength(0);
    expect(seen.map((answer) => [answer.provider.name, answer.passedOver[0]?.reason])).toEqual([['b', 'missing_key'], ['b', 'missing_key']]);
  }));

  it('turns thinking off in the form every provider understands', async () => withTempDir('model-route-', async (dir) => {
    const { a, ask } = await route(dir, answers('ok'), answers('ok'));
    await ask({ thinking: { type: 'disabled' } });
    await ask({ thinking: { type: 'enabled' }, reasoning_effort: 'high' });
    expect(a.requests.map(({ body }) => body.reasoning_effort)).toEqual(['none', 'high']);
  }));

  it('passes on replies that are not streamed', async () => withTempDir('model-route-', async (dir) => {
    const { ask } = await route(dir, (_request, response) => { response.writeHead(200).end('{"choices":[]}'); },
      (_request, response) => { response.writeHead(200).end('{"choices":[{"message":{"content":"whole"}}]}'); });
    expect(await ask({ stream: false })).toEqual({ status: 200, content: 'whole' });
  }));

  it('refuses callers without the token', async () => withTempDir('model-route-', async (dir) => {
    const { a, router } = await route(dir, answers('ok'), answers('ok'));
    const response = await fetch(`${router.url}/chat/completions`, { method: 'POST', body: '{}' });
    expect(response.status).toBe(401);
    expect(a.requests).toHaveLength(0);
  }));

  it('stops asking the provider when the agent gives up', async () => withTempDir('model-route-', async (dir) => {
    let closed!: () => void;
    const providerClosed = new Promise<void>((resolve) => { closed = resolve; });
    const { b, router } = await route(dir, (_request, response) => {
      response.on('close', closed);
      openStream(response).write(delta({ content: 'long' }));
    }, answers('from b'));
    const stop = new AbortController();
    const response = await fetch(`${router.url}/chat/completions`, {
      method: 'POST', signal: stop.signal, headers: { Authorization: `Bearer ${router.token}` }, body: JSON.stringify({ stream: true, messages: [] }),
    });
    expect(response.status).toBe(200);
    stop.abort();
    await providerClosed;
    expect(b.requests).toHaveLength(0);
  }));

  it('notes a switch once, and the return', async () => withTempDir('model-route-', async (dir) => {
    let working = true;
    const { ask, clock, answersSeen } = await route(dir, (request, response) => (working ? answers('a') : never)(request, response), answers('b'));
    await ask();
    working = false;
    await ask();
    await ask();
    working = true;
    clock.now += 61_000;
    await ask();
    const note = createModelRouteSwitchNotes();
    expect(answersSeen.map(note)).toEqual([null, "Answered by b: a didn't reply in time.", null, 'a is answering again.']);
  }));
});
