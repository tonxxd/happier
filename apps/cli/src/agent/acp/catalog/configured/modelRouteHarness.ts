import { readCustomAcpSessionControlV1 } from '@happier-dev/agents';
import {
  DEFAULT_MODEL_ROUTE_CONTEXT_WINDOW,
  MODEL_ROUTE_HARNESS_OPTION_ID,
  MODEL_ROUTE_HARNESSES,
  MODEL_ROUTE_TOKEN_ENV_KEY,
  MODEL_ROUTE_URL_ENV_KEY,
  type ModelRouteHarnessV1,
} from '@happier-dev/protocol';

import type { SessionConfigOption } from '@/agent/acp/AcpBackend';
import { readModelRoute } from '@/agent/modelRoutes/resolveModelRoute';
import { resolveSessionConfigOptionOverridesFromMetadataSnapshot } from '@/agent/runtime/sessionConfigOptionOverrideSync';
import type { Metadata, PermissionMode } from '@/api/types';
import { OpenCodeTransport } from '@/backends/opencode/acp/transport';
import { resolveOpenCodeCliLaunchSpec } from '@/backends/opencode/utils/resolveOpenCodeCliCommand';
import { resolveOpenCodeFamilyPermissionConfig } from '@/backends/openCodeFamily/permission/openCodeFamilyPermissionPolicy';

import type { ResolvedConfiguredAcpBackend } from './resolveConfiguredAcpBackendFromAccountSettings';

const PROVIDER_NAME = 'Happier';
const MODEL_REF = { provider: 'happier-route', model: 'model' } as const;
const MAX_OUTPUT_TOKENS = 32_000;

export type ModelRouteHarnessSettings = Readonly<{ harness: ModelRouteHarnessV1; contextWindow: number }>;

/** `null`: the agent has no model route, so only its own program can run it. */
export function readModelRouteHarnessSettings(
  accountSettings: Readonly<Record<string, unknown>>,
  backendId: string,
): ModelRouteHarnessSettings | null {
  const route = readModelRoute(accountSettings, backendId);
  if (!route?.providers.some((provider) => provider.enabled)) return null;
  return { harness: route.harness ?? 'agent', contextWindow: route.contextWindow ?? DEFAULT_MODEL_ROUTE_CONTEXT_WINDOW };
}

/** A conversation stays with the program that holds it. A new one follows the choice for this chat, then the route. */
export function resolveSessionModelRouteHarness(params: Readonly<{
  metadata: Metadata | null;
  reopens: boolean;
  settings: ModelRouteHarnessSettings | null;
}>): ModelRouteHarnessV1 {
  if (!params.settings) return 'agent';
  const control = readCustomAcpSessionControlV1(params.metadata);
  if (control || params.reopens) return control?.harness ?? 'agent';
  const chosen = resolveSessionConfigOptionOverridesFromMetadataSnapshot({ metadata: params.metadata })
    .find((entry) => entry.configId === MODEL_ROUTE_HARNESS_OPTION_ID)?.valueId;
  return MODEL_ROUTE_HARNESSES.find((harness) => harness === chosen) ?? params.settings.harness;
}

export function buildModelRouteHarnessOption(
  backend: ResolvedConfiguredAcpBackend,
  settings: ModelRouteHarnessSettings,
): SessionConfigOption {
  return {
    id: MODEL_ROUTE_HARNESS_OPTION_ID,
    name: 'Run with',
    category: 'model_option',
    type: 'select',
    currentValue: settings.harness,
    options: [
      { value: 'agent', name: backend.description || backend.title },
      { value: 'opencode', name: 'OpenCode' },
    ],
  };
}

/** OpenCode names a model after its provider too. There is only one here, so the prefix says nothing. */
class RoutedOpenCodeTransport extends OpenCodeTransport {
  override filterStdoutLine(line: string): string | null {
    return super.filterStdoutLine(line)?.replaceAll(`"name":"${PROVIDER_NAME} / `, '"name":"') ?? null;
  }
}

/** The program and environment to start for one harness. The agent's own program is left as it is set up. */
export function applyModelRouteHarness(params: Readonly<{
  harness: ModelRouteHarnessV1;
  backend: ResolvedConfiguredAcpBackend;
  launchEnv: Readonly<Record<string, string>>;
  contextWindow: number;
  permissionMode?: PermissionMode;
  processEnv?: NodeJS.ProcessEnv;
}>): Readonly<{ backend: ResolvedConfiguredAcpBackend; launchEnv: Readonly<Record<string, string>> }> {
  const { backend, launchEnv } = params;
  if (params.harness === 'agent') return { backend, launchEnv };
  const spec = resolveOpenCodeCliLaunchSpec({ ...process.env, ...params.processEnv });
  const model = `${MODEL_REF.provider}/${MODEL_REF.model}`;
  const config = {
    share: 'disabled',
    autoupdate: false,
    enabled_providers: [MODEL_REF.provider],
    model,
    small_model: model,
    // OpenCode 2 no longer reads OPENCODE_PERMISSION.
    permission: resolveOpenCodeFamilyPermissionConfig(params.permissionMode),
    provider: {
      [MODEL_REF.provider]: {
        name: PROVIDER_NAME,
        npm: '@ai-sdk/openai-compatible',
        options: { baseURL: launchEnv[MODEL_ROUTE_URL_ENV_KEY], apiKey: launchEnv[MODEL_ROUTE_TOKEN_ENV_KEY] },
        models: {
          [MODEL_REF.model]: {
            name: backend.title,
            reasoning: true,
            tool_call: true,
            attachment: true,
            modalities: { input: ['text', 'image'], output: ['text'] },
            limit: { context: params.contextWindow, output: Math.min(MAX_OUTPUT_TOKENS, Math.floor(params.contextWindow / 4)) },
          },
        },
      },
    },
  };
  return {
    backend: {
      ...backend,
      command: spec.command,
      args: [...spec.args, 'acp'],
      capabilities: { ...backend.capabilities, supportsLoadSession: true },
      createTransport: () => new RoutedOpenCodeTransport(),
    },
    launchEnv: { ...launchEnv, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) },
  };
}

type OptionValue = string | number | boolean | null;

function offers(option: SessionConfigOption | undefined, value: OptionValue): boolean {
  return option?.options?.some((choice) => String(choice.value) === String(value)) === true;
}

/**
 * A model or effort picked for the agent's own program may be unknown to the one that runs. The route
 * decides the model anyway, so such a choice is dropped instead of failing the chat.
 */
export function acceptsHarnessModel(harness: ModelRouteHarnessV1, modelId: string, options: readonly SessionConfigOption[] | null): boolean {
  return harness === 'agent' || offers(options?.find((option) => option.id === 'model'), modelId);
}

export function acceptsHarnessOption(
  harness: ModelRouteHarnessV1,
  configId: string,
  value: OptionValue,
  options: readonly SessionConfigOption[] | null,
): boolean {
  if (configId === MODEL_ROUTE_HARNESS_OPTION_ID) return false;
  return harness === 'agent' || offers(options?.find((option) => option.id === configId), value);
}
