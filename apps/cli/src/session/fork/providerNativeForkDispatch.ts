import { getProviderNativeForkHandler } from '@/backends/catalog';
import type {
  ProviderNativeForkDispatchResult,
  ProviderNativeForkParams,
} from '@/backends/forking/providerNativeForkHandler';

export async function dispatchProviderNativeFork(
  params: ProviderNativeForkParams,
): Promise<ProviderNativeForkDispatchResult | null> {
  const handler = await getProviderNativeForkHandler(params.agentId as any);
  return handler ? await handler(params) : null;
}
