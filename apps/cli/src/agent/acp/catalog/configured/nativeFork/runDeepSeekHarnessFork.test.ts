import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { withTempDir } from '@/testkit/fs/tempDir';

import { runDeepSeekHarnessFork } from './runDeepSeekHarnessFork';

describe('runDeepSeekHarnessFork', () => {
  it('starts an agent that needs a model route, although copying a conversation opens none', async () => {
    await withTempDir('happier-harness-fork-route-', async (cwd) => {
      const script = join(cwd, 'agent.mjs');
      await writeFile(script, `
        import { readFileSync, writeFileSync } from 'node:fs';
        if (!process.env.HAPPIER_MODEL_ROUTE_URL || !process.env.HAPPIER_MODEL_ROUTE_TOKEN) process.exit(1);
        const request = JSON.parse(readFileSync(process.env.HAPPIER_HARNESS_FORK_REQUEST, 'utf8'));
        writeFileSync(request.resultPath, JSON.stringify({ ok: true }));
        process.exit(0);
      `);
      const { result } = await runDeepSeekHarnessFork({
        command: process.execPath, args: [script], cwd, env: { PATH: process.env.PATH }, sessionId: 'parent', cut: { kind: 'latest' },
      });
      expect(result).toEqual({ ok: true });
    });
  });
});
