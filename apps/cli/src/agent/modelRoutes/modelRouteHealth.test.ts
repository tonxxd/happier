import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { withTempDir } from '@/testkit/fs/tempDir';

import { createModelRouteHealth } from './modelRouteHealth';

const provider = { id: 'a', name: 'A', baseUrl: 'https://a.example/v1', model: 'm', apiKey: 'secret-key', replyTimeoutMs: 1 };
const minutes = (count: number) => count * 60_000;

describe('createModelRouteHealth', () => {
  it('rests longer after each failure in an outage, up to ten minutes, and starts over once it works', async () => withTempDir('model-route-health-', async (dir) => {
    let now = 1_000_000;
    const path = join(dir, 'health.json');
    const health = createModelRouteHealth({ path, nowMs: () => now });
    const restAfterFailure = () => {
      health.markFailed(provider);
      const start = now;
      while (health.isResting(provider)) now += 1_000;
      return now - start;
    };
    expect([restAfterFailure(), restAfterFailure(), restAfterFailure(), restAfterFailure(), restAfterFailure()])
      .toEqual([minutes(1), minutes(2), minutes(4), minutes(8), minutes(10)]);
    health.markWorking(provider);
    expect(restAfterFailure()).toBe(minutes(1));
  }));

  it('is shared by chats on this computer and separate per model', async () => withTempDir('model-route-health-', async (dir) => {
    const path = join(dir, 'health.json');
    createModelRouteHealth({ path }).markFailed(provider);
    const otherChat = createModelRouteHealth({ path });
    expect(otherChat.isResting(provider)).toBe(true);
    expect(otherChat.isResting({ ...provider, model: 'other' })).toBe(false);
  }));
});
