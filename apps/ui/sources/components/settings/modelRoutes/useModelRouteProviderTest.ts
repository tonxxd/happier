import * as React from 'react';

import type { DaemonModelRoutesTestProviderResponse, ModelRouteProviderV1 } from '@happier-dev/protocol';

import { resolveMachineServerId } from '@/components/settings/mcpServers/resolveMachineServerId';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { machineModelRoutesTestProvider } from '@/sync/ops/machineModelRoutes';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, type RpcErrorCarrier } from '@/sync/runtime/rpcErrors';
import { t } from '@/text';

function describeResult(result: DaemonModelRoutesTestProviderResponse): string {
    if (result.ok) return t('settingsModelRoutes.testAnswered', { seconds: (result.durationMs / 1000).toFixed(1) });
    switch (result.reason) {
        case 'http_error': return t('settingsModelRoutes.testHttpError', { status: String(result.status ?? '') });
        case 'no_reply': return t('settingsModelRoutes.testNoReply');
        case 'connection_failed': return t('settingsModelRoutes.testConnectionFailed');
        case 'invalid_reply': return t('settingsModelRoutes.testInvalidReply');
        case 'missing_key': return t('settingsModelRoutes.testMissingKey');
        case 'invalid_request': return t('settingsModelRoutes.invalid');
    }
}

function describeError(error: unknown): string {
    const carrier = error as RpcErrorCarrier;
    return isRpcMethodNotFoundError(carrier) || isRpcMethodNotAvailableError(carrier)
        ? t('settingsModelRoutes.testServiceTooOld')
        : t('settingsModelRoutes.testComputerUnavailable');
}

/** The latest test of one provider from each computer, as text to show. */
export function useModelRouteProviderTest(machines: readonly Machine[], provider: ModelRouteProviderV1 | null) {
    const [results, setResults] = React.useState<Readonly<Record<string, string>>>({});
    const signature = JSON.stringify(provider);
    const signatureRef = React.useRef(signature);
    signatureRef.current = signature;
    // A result describes the provider as it was tested, so an edit clears it.
    React.useEffect(() => setResults({}), [signature]);

    const test = React.useCallback(async (machineId: string) => {
        if (!provider) return;
        const show = (text: string) => {
            if (signatureRef.current === signature) setResults((current) => ({ ...current, [machineId]: text }));
        };
        show(t('settingsModelRoutes.testing'));
        try {
            show(describeResult(await machineModelRoutesTestProvider(machineId, provider, {
                serverId: resolveMachineServerId(machines, machineId),
            })));
        } catch (error) {
            show(describeError(error));
        }
    }, [machines, provider, signature]);

    return { results, test };
}
