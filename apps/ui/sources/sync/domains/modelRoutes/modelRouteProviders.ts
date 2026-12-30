import type { ModelRouteProviderV1, ModelRoutesSettingsV1, ModelRouteV1 } from '@happier-dev/protocol';

export function readModelRoute(settings: ModelRoutesSettingsV1, backendId: string): ModelRouteV1 | null {
    return settings.routes.find((route) => route.backendId === backendId) ?? null;
}

export function readModelRouteProviders(settings: ModelRoutesSettingsV1, backendId: string): readonly ModelRouteProviderV1[] {
    return readModelRoute(settings, backendId)?.providers ?? [];
}

/** Replaces one agent's route. An agent left without providers has no route. */
export function withModelRoute(settings: ModelRoutesSettingsV1, route: ModelRouteV1): ModelRoutesSettingsV1 {
    const known = settings.routes.some((entry) => entry.backendId === route.backendId);
    const routes = known
        ? settings.routes.map((entry) => (entry.backendId === route.backendId ? route : entry))
        : [...settings.routes, route];
    return { ...settings, routes: routes.filter((entry) => entry.providers.length > 0) };
}
