import { z } from 'zod';

import { lazySchema } from '../lazySchema.js';
import { McpValueRefV1Schema } from '../mcpServers/settingsV1.js';

/**
 * Model routes: one model of a custom agent, served by an ordered list of OpenAI-compatible providers.
 * The agent talks to a local address; the first provider that answers serves the request.
 */

/** Long enough for a busy provider to start answering, short enough to switch before the user gives up. */
export const DEFAULT_MODEL_ROUTE_REPLY_TIMEOUT_MS = 12_000;

/** The agent reads its model address and its per-chat token from these variables. */
export const MODEL_ROUTE_URL_ENV_KEY = 'HAPPIER_MODEL_ROUTE_URL';
export const MODEL_ROUTE_TOKEN_ENV_KEY = 'HAPPIER_MODEL_ROUTE_TOKEN';

/** `agent`: the custom agent's own program. The others are started by Happier with the same route. */
export const MODEL_ROUTE_HARNESSES = ['agent', 'opencode'] as const;
export type ModelRouteHarnessV1 = (typeof MODEL_ROUTE_HARNESSES)[number];
/** The choice for a single chat travels as this start option. No agent knows it. */
export const MODEL_ROUTE_HARNESS_OPTION_ID = 'happier_run_with';
/** Safe for most models. An agent that believes in more room than there is fails late in a chat. */
export const DEFAULT_MODEL_ROUTE_CONTEXT_WINDOW = 128_000;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const ModelRouteProviderV1Schema = lazySchema(() => z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  /** Base address, without `/chat/completions`. */
  baseUrl: z.string().trim().refine(isHttpUrl, 'Enter an http or https address'),
  model: z.string().trim().min(1),
  apiKey: McpValueRefV1Schema,
  /** How long to wait for the first part of a reply before trying the next provider. */
  replyTimeoutMs: z.number().int().positive().default(DEFAULT_MODEL_ROUTE_REPLY_TIMEOUT_MS),
  enabled: z.boolean().default(true),
}));
export type ModelRouteProviderV1 = z.infer<typeof ModelRouteProviderV1Schema>;

export const ModelRouteV1Schema = lazySchema(() => z.object({
  /** The custom agent (`acpCatalogSettingsV1.backends[].id`) that uses this route. */
  backendId: z.string().min(1),
  /** Tried in this order. */
  providers: z.array(ModelRouteProviderV1Schema).default([]),
  /** What new chats run with. A choice from a newer version falls back to the agent's own program. */
  harness: z.enum(MODEL_ROUTE_HARNESSES).optional().catch(undefined),
  /** Tokens the model can read. The agent's own program has its own setting for this. */
  contextWindow: z.number().int().positive().optional().catch(undefined),
}));
export type ModelRouteV1 = z.infer<typeof ModelRouteV1Schema>;

export const ModelRoutesSettingsV1Schema = lazySchema(() => z.object({
  v: z.literal(1).default(1),
  routes: z.array(ModelRouteV1Schema).default([]),
}).superRefine((value, ctx) => {
  const seen = new Set<string>();
  value.routes.forEach((route, index) => {
    if (seen.has(route.backendId)) {
      ctx.addIssue({ code: 'custom', message: `Duplicate model route: ${route.backendId}`, path: ['routes', index, 'backendId'] });
    }
    seen.add(route.backendId);
  });
}));
export type ModelRoutesSettingsV1 = z.infer<typeof ModelRoutesSettingsV1Schema>;
