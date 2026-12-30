import { MODEL_ROUTE_TOKEN_ENV_KEY, MODEL_ROUTE_URL_ENV_KEY } from '@happier-dev/protocol';

import { createModelRouteHealth } from '@/agent/modelRoutes/modelRouteHealth';
import { readEnabledModelRouteProviders, resolveModelRouteProviders } from '@/agent/modelRoutes/resolveModelRoute';
import { startModelRouter, type ModelRouteAnswer } from '@/agent/modelRoutes/startModelRouter';
import type { Credentials } from '@/persistence';

import { materializeConfiguredAcpEnvironment } from './materializeConfiguredAcpEnvironment';
import type { ResolvedConfiguredAcpBackend } from './resolveConfiguredAcpBackendFromAccountSettings';

export type ConfiguredAcpLaunch = Readonly<{
  env: Readonly<Record<string, string>>;
  /** Call when the agent has stopped. */
  close: () => Promise<void>;
}>;

/**
 * Everything a custom agent needs before it starts: its own variables and, when it has a model route,
 * the local address that serves the route. The agent never receives the providers' keys.
 */
export async function prepareConfiguredAcpLaunch(params: Readonly<{
  backend: ResolvedConfiguredAcpBackend;
  accountSettings: Readonly<Record<string, unknown>>;
  credentials: Credentials;
  processEnv?: NodeJS.ProcessEnv;
  onModelRouteAnswer?: (answer: ModelRouteAnswer) => void;
}>): Promise<ConfiguredAcpLaunch> {
  const env = materializeConfiguredAcpEnvironment(params);
  const providers = readEnabledModelRouteProviders(params.accountSettings, params.backend.backendId);
  if (providers.length === 0) return { env, close: async () => {} };

  const router = await startModelRouter({
    providers: resolveModelRouteProviders({
      providers,
      accountSettings: params.accountSettings,
      credentials: params.credentials,
      processEnv: params.processEnv ?? process.env,
    }),
    health: createModelRouteHealth(),
    onAnswer: params.onModelRouteAnswer,
  });
  return {
    env: { ...env, [MODEL_ROUTE_URL_ENV_KEY]: router.url, [MODEL_ROUTE_TOKEN_ENV_KEY]: router.token },
    close: router.close,
  };
}
