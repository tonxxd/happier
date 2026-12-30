import {
    DaemonModelRoutesTestProviderRequestSchema,
    DaemonModelRoutesTestProviderResponseSchema,
    type DaemonModelRoutesTestProviderRequest,
    type DaemonModelRoutesTestProviderResponse,
    type ModelRouteProviderV1,
} from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';

/** The computer reads the account settings first, then waits for the provider. */
const EXTRA_WAIT_MS = 15_000;

/** Asks a computer to send one short request to a provider, the way a chat would. */
export async function machineModelRoutesTestProvider(
    machineId: string,
    provider: ModelRouteProviderV1,
    opts?: Readonly<{ serverId?: string | null }>,
): Promise<DaemonModelRoutesTestProviderResponse> {
    const response = await machineRpcWithServerScope<unknown, DaemonModelRoutesTestProviderRequest>({
        machineId,
        serverId: opts?.serverId,
        timeoutMs: provider.replyTimeoutMs + EXTRA_WAIT_MS,
        method: RPC_METHODS.DAEMON_MODEL_ROUTES_TEST_PROVIDER,
        payload: DaemonModelRoutesTestProviderRequestSchema.parse({ provider }),
    });
    const parsed = DaemonModelRoutesTestProviderResponseSchema.safeParse(response);
    if (!parsed.success) {
        throw new Error(`Unsupported response from machine RPC (${RPC_METHODS.DAEMON_MODEL_ROUTES_TEST_PROVIDER})`);
    }
    return parsed.data;
}
