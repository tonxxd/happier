import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { configuration } from '@/configuration';
import { writeJsonAtomicSync } from '@/utils/fs/writeJsonAtomicSync';

import type { ResolvedModelRouteProvider } from './resolveModelRoute';

/**
 * Remembers which providers are failing, for every chat on this computer, so one outage costs one
 * wait instead of one per chat and per message. Losing this file only costs another wait.
 */
export type ModelRouteHealth = Readonly<{
  isResting: (provider: ResolvedModelRouteProvider) => boolean;
  markFailed: (provider: ResolvedModelRouteProvider) => void;
  markWorking: (provider: ResolvedModelRouteProvider) => void;
}>;

const FIRST_REST_MS = 60_000;
const LONGEST_REST_MS = 10 * 60_000;
/** Failures further apart than this are separate outages. */
const SAME_OUTAGE_MS = 30 * 60_000;

const HealthFileSchema = z.record(z.string(), z.object({
  failures: z.number().int().positive(),
  failedAt: z.number(),
  restUntil: z.number(),
}));

function healthKey(provider: ResolvedModelRouteProvider): string {
  return `${provider.baseUrl} ${provider.model}`;
}

export function createModelRouteHealth(params: Readonly<{ path?: string; nowMs?: () => number }> = {}): ModelRouteHealth {
  const path = params.path ?? join(configuration.activeServerDir, 'model-routes-health.json');
  const nowMs = params.nowMs ?? Date.now;
  const read = (): z.infer<typeof HealthFileSchema> => {
    try {
      return HealthFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      return {};
    }
  };

  return {
    isResting: (provider) => (read()[healthKey(provider)]?.restUntil ?? 0) > nowMs(),
    markFailed: (provider) => {
      const entries = read();
      const previous = entries[healthKey(provider)];
      const now = nowMs();
      // Several requests that were already under way count as one failure.
      if (previous && previous.restUntil > now) return;
      const failures = previous && now - previous.failedAt < SAME_OUTAGE_MS ? previous.failures + 1 : 1;
      writeJsonAtomicSync(path, {
        ...entries,
        [healthKey(provider)]: {
          failures,
          failedAt: now,
          restUntil: now + Math.min(FIRST_REST_MS * 2 ** (failures - 1), LONGEST_REST_MS),
        },
      });
    },
    markWorking: (provider) => {
      const { [healthKey(provider)]: previous, ...others } = read();
      if (previous) writeJsonAtomicSync(path, others);
    },
  };
}
