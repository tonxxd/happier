import { z } from 'zod';

import { lazySchema } from '../lazySchema.js';
import { ModelRouteProviderV1Schema } from './settingsV1.js';

export const ModelRouteFailureReasonV1Schema = lazySchema(() => z.enum([
  /** The provider answered with an error status. */
  'http_error',
  /** Nothing arrived within the wait limit. */
  'no_reply',
  /** The provider could not be reached, or the connection broke. */
  'connection_failed',
  /** The provider answered, but not with a usable chat reply. */
  'invalid_reply',
  /** The saved key is missing or cannot be unlocked on this computer. */
  'missing_key',
]));
export type ModelRouteFailureReasonV1 = z.infer<typeof ModelRouteFailureReasonV1Schema>;

/** Tries one provider, saved or not, from the computer that receives the call. */
export const DaemonModelRoutesTestProviderRequestSchema = lazySchema(() => z.object({
  provider: ModelRouteProviderV1Schema,
}).passthrough());
export type DaemonModelRoutesTestProviderRequest = z.infer<typeof DaemonModelRoutesTestProviderRequestSchema>;

export const DaemonModelRoutesTestProviderResponseSchema = lazySchema(() => z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), durationMs: z.number().int().min(0) }).passthrough(),
  z.object({
    ok: z.literal(false),
    reason: z.union([ModelRouteFailureReasonV1Schema, z.literal('invalid_request')]),
    status: z.number().int().optional(),
    durationMs: z.number().int().min(0),
  }).passthrough(),
]));
export type DaemonModelRoutesTestProviderResponse = z.infer<typeof DaemonModelRoutesTestProviderResponseSchema>;
