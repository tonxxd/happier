import type { ModelRouteProviderV1, ModelRoutesSettingsV1 } from '@happier-dev/protocol';

export function readModelRouteProviders(settings: ModelRoutesSettingsV1, backendId: string): readonly ModelRouteProviderV1[] {
    return settings.routes.find((route) => route.backendId === backendId)?.providers ?? [];
}

/** Replaces one agent's providers. An agent left without providers has no route. */
export function withModelRouteProviders(
    settings: ModelRoutesSettingsV1,
    backendId: string,
    providers: readonly ModelRouteProviderV1[],
): ModelRoutesSettingsV1 {
    const route = { backendId, providers: [...providers] };
    const known = settings.routes.some((entry) => entry.backendId === backendId);
    const routes = known
        ? settings.routes.map((entry) => (entry.backendId === backendId ? route : entry))
        : [...settings.routes, route];
    return { ...settings, routes: routes.filter((entry) => entry.providers.length > 0) };
}
