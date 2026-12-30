import {
  ModelRoutesSettingsV1Schema,
  type ModelRouteProviderV1,
  type ModelRouteV1,
} from '@happier-dev/protocol';

import type { Credentials } from '@/persistence';
import {
  deriveSettingsSecretsKeyForCredentials,
  deriveSettingsSecretsReadKeysForCredentials,
  indexSavedSecretsByIdFromAccountSettings,
  resolveMcpValueRefPlaintext,
} from '@/mcp/servers/resolveMcpValueRefPlaintext';

export type ResolvedModelRouteProvider = Readonly<{
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  /** `null` when the saved key is missing or cannot be unlocked on this computer. */
  apiKey: string | null;
  replyTimeoutMs: number;
}>;

export function resolveModelRouteProviders(params: Readonly<{
  providers: readonly ModelRouteProviderV1[];
  accountSettings: Readonly<Record<string, unknown>>;
  credentials: Credentials;
  processEnv: NodeJS.ProcessEnv;
}>): readonly ResolvedModelRouteProvider[] {
  const savedSecretsById = indexSavedSecretsByIdFromAccountSettings(params.accountSettings);
  const settingsSecretsKey = deriveSettingsSecretsKeyForCredentials(params.credentials);
  const settingsSecretsReadKeys = deriveSettingsSecretsReadKeysForCredentials(params.credentials);
  return params.providers.map((provider) => ({
    id: provider.id,
    name: provider.name,
    baseUrl: provider.baseUrl.replace(/\/+$/, ''),
    model: provider.model,
    apiKey: resolveMcpValueRefPlaintext({
      valueRef: provider.apiKey,
      savedSecretsById,
      settingsSecretsKey,
      settingsSecretsReadKeys,
      processEnv: params.processEnv,
    })?.trim() || null,
    replyTimeoutMs: provider.replyTimeoutMs,
  }));
}

export function readModelRoute(accountSettings: Readonly<Record<string, unknown>>, backendId: string): ModelRouteV1 | null {
  const parsed = ModelRoutesSettingsV1Schema.safeParse(accountSettings.modelRoutesV1 ?? {});
  return parsed.success ? parsed.data.routes.find((route) => route.backendId === backendId) ?? null : null;
}

export function readEnabledModelRouteProviders(
  accountSettings: Readonly<Record<string, unknown>>,
  backendId: string,
): readonly ModelRouteProviderV1[] {
  return readModelRoute(accountSettings, backendId)?.providers.filter((provider) => provider.enabled) ?? [];
}
