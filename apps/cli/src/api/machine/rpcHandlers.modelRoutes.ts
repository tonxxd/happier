import {
  DaemonModelRoutesTestProviderRequestSchema,
  type DaemonModelRoutesTestProviderResponse,
} from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import { ProviderFailure, requestProviderReply } from '@/agent/modelRoutes/requestProviderReply';
import { resolveModelRouteProviders } from '@/agent/modelRoutes/resolveModelRoute';
import { readCredentials, type Credentials } from '@/persistence';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';

import type { RpcHandlerManager } from '../rpc/RpcHandlerManager';

const TEST_REQUEST = JSON.stringify({
  stream: true,
  max_tokens: 16,
  messages: [{ role: 'user', content: 'Reply with OK.' }],
});

export function registerMachineModelRoutesRpcHandlers(params: Readonly<{
  rpcHandlerManager: Pick<RpcHandlerManager, 'registerHandler'>;
  deps?: Readonly<{
    readCredentials?: () => Promise<Credentials | null>;
    bootstrapAccountSettingsContext?: typeof bootstrapAccountSettingsContext;
  }>;
}>): void {
  const readCredentialsImpl = params.deps?.readCredentials ?? readCredentials;
  const bootstrapImpl = params.deps?.bootstrapAccountSettingsContext ?? bootstrapAccountSettingsContext;

  params.rpcHandlerManager.registerHandler(
    RPC_METHODS.DAEMON_MODEL_ROUTES_TEST_PROVIDER,
    async (raw: unknown): Promise<DaemonModelRoutesTestProviderResponse> => {
      const parsed = DaemonModelRoutesTestProviderRequestSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, reason: 'invalid_request', durationMs: 0 };
      const credentials = await readCredentialsImpl();
      if (!credentials) return { ok: false, reason: 'missing_key', durationMs: 0 };
      // The key may have been saved a moment ago on another device.
      const { settings } = await bootstrapImpl({ credentials, mode: 'blocking', refresh: 'force' });
      const [provider] = resolveModelRouteProviders({
        providers: [parsed.data.provider],
        accountSettings: settings,
        credentials,
        processEnv: process.env,
      });
      if (!provider) return { ok: false, reason: 'invalid_request', durationMs: 0 };

      const startedAt = Date.now();
      let answeredAt = startedAt;
      try {
        await requestProviderReply({
          provider,
          body: JSON.parse(TEST_REQUEST),
          requestBytes: TEST_REQUEST.length,
          signal: new AbortController().signal,
          sink: { start: () => { answeredAt = Date.now(); }, write: () => {} },
        });
        return { ok: true, durationMs: answeredAt - startedAt };
      } catch (error) {
        if (!(error instanceof ProviderFailure)) throw error;
        return {
          ok: false,
          reason: error.reason,
          ...(error.status === undefined ? {} : { status: error.status }),
          durationMs: Date.now() - startedAt,
        };
      }
    },
  );
}
