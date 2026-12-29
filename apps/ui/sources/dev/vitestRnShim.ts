import expoConstantsStub from './expoConstantsStub';
import * as expoStub from './expoStub';
import expoModulesCoreStub from './expoModulesCoreStub';
import * as reactNativeRootStub from './reactNativeStub';
import reactNativeInternalProxy, { codegenNativeCommands, codegenNativeComponent } from './reactNativeInternalStub';
import reactNativeVirtualizedListsStub from './reactNativeVirtualizedListsStub';
import { getVitestNodeBuiltin } from './vitestNodeBuiltins';

type NodeModuleWithLoader = {
    _load?: (...args: unknown[]) => unknown;
    _extensions?: Record<string, (mod: { exports: unknown }, filename: string) => void>;
};

type NodeBuiltinModule = Readonly<{
    createRequire: (filename: string | URL) => ((id: string) => unknown) & { resolve(id: string): string };
}>;

type NodeBuiltinPath = Readonly<{
    resolve: (...paths: string[]) => string;
}>;

type NodeBuiltinUrl = Readonly<{
    fileURLToPath: (url: string | URL) => string;
}>;

type NodeBuiltinFs = Readonly<{
    existsSync: (path: string) => boolean;
    writeFileSync: (path: string, data: string) => void;
}>;

export type VitestRnShimOptions = Readonly<{
    traceFile?: string | null;
}>;

const SHIM_INSTALLED_KEY = '__HAPPIER_VITEST_RN_SHIM_INSTALLED__';
const ASSET_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ttf', '.otf']);
const ALIAS_REQUIRE_ALLOWLIST = ['agents/providers/auggie/AuggieIndexingChip'];

function hasAssetExtension(path: string): boolean {
    for (const ext of ASSET_EXTENSIONS) {
        if (path.toLowerCase().endsWith(ext)) return true;
    }
    return false;
}

function isAllowedAliasRequire(aliasPath: string): boolean {
    if (hasAssetExtension(aliasPath)) return true;
    return ALIAS_REQUIRE_ALLOWLIST.some((prefix) => aliasPath.startsWith(prefix));
}

function isExpoModulesCoreSourcePath(request: string): boolean {
    return /(?:^|[\\/])node_modules[\\/](?:@[^\\/]+[\\/])?expo-modules-core[\\/]src[\\/]index\.ts$/.test(request);
}

function isExpoConstantsSourcePath(request: string): boolean {
    return /(?:^|[\\/])node_modules[\\/](?:@[^\\/]+[\\/])?expo-constants[\\/]src[\\/]Constants\.ts$/.test(request);
}

const EXPO_STATUS_BAR_STUB = { useVerticalBarEdgeIOS: () => null } as const;
const EXPO_GLASS_EFFECT_STUB = { GlassView: 'GlassView', isLiquidGlassAvailable: () => false } as const;

const CODEGEN_EXPORTS: Readonly<Record<PropertyKey, unknown>> = { codegenNativeCommands, codegenNativeComponent };

// What installed packages get from `require('react-native')`. A suite's own `react-native` mock describes
// what the app uses: it carries neither the codegen helpers native libraries call at import time nor every
// export a package merely reads. Vitest throws for an export a mock lacks, where React Native has none.
const reactNativeForDependencies = new Proxy(reactNativeRootStub, {
    get: (target, key) => CODEGEN_EXPORTS[key] ?? (key in target ? Reflect.get(target, key) : undefined),
});

const packagesForNodeRequire = new Map<string, unknown>();

/**
 * Answers an installed package's `require(<specifier>)` with the module Vitest imports for the same name,
 * for packages whose own build only a bundler can load.
 */
export async function loadVitestPackageForNodeRequire(specifier: string): Promise<void> {
    packagesForNodeRequire.set(specifier, await import(/* @vite-ignore */ specifier));
}

export function installVitestRnShim(options: VitestRnShimOptions = {}): void {
    const globalState = globalThis as Record<string, unknown>;
    if (globalState[SHIM_INSTALLED_KEY] === true) return;
    globalState[SHIM_INSTALLED_KEY] = true;

    const traceFile = options.traceFile ?? process.env.VITEST_TRACE_LOAD ?? null;
    // Vitest transforms setup files in jsdom's client mode. Static `node:*` imports are replaced
    // with browser-external shims there even though the test still runs inside Node. Resolve the
    // genuine builtins from the host process so this shared setup works in both node and jsdom.
    const { createRequire } = getVitestNodeBuiltin<NodeBuiltinModule>('node:module');
    const { resolve } = getVitestNodeBuiltin<NodeBuiltinPath>('node:path');
    const { fileURLToPath } = getVitestNodeBuiltin<NodeBuiltinUrl>('node:url');
    const { existsSync, writeFileSync } = getVitestNodeBuiltin<NodeBuiltinFs>('node:fs');
    const sourcesDir = (() => {
        try {
            const url = new URL('..', import.meta.url);
            if (url.protocol === 'file:') return fileURLToPath(url);
        } catch {
            // ignore
        }
        // Some Vitest environments (for example jsdom) can evaluate modules with non-file URLs.
        // Fall back to the UI workspace root.
        return resolve(process.cwd(), 'sources');
    })();
    const requireBase = (() => {
        try {
            const url = new URL(import.meta.url);
            if (url.protocol === 'file:') return url;
        } catch {
            // ignore
        }
        return resolve(sourcesDir, 'dev', 'vitestRnShim.ts');
    })();
    const nodeRequire = createRequire(requireBase);
    const Module = nodeRequire('node:module') as NodeModuleWithLoader;
    const recentLoads: string[] = [];

    const resolveAlias = (request: string): string => resolve(sourcesDir, request.slice(2));
    const loadAlias = (request: string): unknown => {
        const aliasPath = request.slice(2);
        if (!isAllowedAliasRequire(aliasPath)) {
            throw new Error(
                `[vitestRnShim] Unsupported alias require("${request}") in Node test runtime. ` +
                'Only asset paths and explicitly allowlisted modules are supported.',
            );
        }
        return nodeRequire(resolveAlias(request));
    };

    if (Module._load) {
        const originalLoad = Module._load;
        Module._load = function patchedLoad(...args: unknown[]): unknown {
            const request = args[0];
            if (typeof request === 'string') {
                if (traceFile) {
                    recentLoads.push(request);
                    if (recentLoads.length > 250) recentLoads.shift();
                }

                if (packagesForNodeRequire.has(request)) return packagesForNodeRequire.get(request);
                // The bundler resolves every nested copy of React to the app's (`metro.config.js`).
                if (/^react(?:-dom)?(?:\/|$)/.test(request)) {
                    return originalLoad.call(this, nodeRequire.resolve(request), ...args.slice(1));
                }
                const importer = (args[1] as { filename?: string } | undefined)?.filename ?? '';
                if (request === 'react-native') return reactNativeForDependencies;
                // PostHog probes for optional native packages. Node cannot finish loading their bundler-only
                // builds, and a half-linked ES module breaks every later import of what it shares.
                if (/[\\/]posthog-react-native[\\/]dist[\\/]optional[\\/]/.test(importer) && !request.startsWith('.')) {
                    throw new Error(`[vitestRnShim] ${request} is not available to posthog-react-native in tests`);
                }
                if (request === 'expo') return expoStub;
                // Platform files or extensionless imports only a bundler resolves.
                if (/^react-native-screens(?:\/|$)/.test(request)) return reactNativeInternalProxy;
                if (request === 'expo-status-bar') return EXPO_STATUS_BAR_STUB;
                if (request === 'expo-glass-effect') return EXPO_GLASS_EFFECT_STUB;
                if (request.startsWith('react-native/')) return reactNativeInternalProxy;
                if (
                    request === 'expo-constants'
                    || request.startsWith('expo-constants/')
                    || isExpoConstantsSourcePath(request)
                ) {
                    return expoConstantsStub;
                }
                if (
                    request === 'expo-modules-core'
                    || request.startsWith('expo-modules-core/')
                    || isExpoModulesCoreSourcePath(request)
                ) {
                    return expoModulesCoreStub;
                }
                if (request === '@react-native/virtualized-lists' || request.startsWith('@react-native/virtualized-lists/')) {
                    return reactNativeVirtualizedListsStub;
                }
                if (request === 'react-native-web' || request.startsWith('react-native-web/')) {
                    return reactNativeInternalProxy;
                }
                if (request.startsWith('@/')) {
                    return loadAlias(request);
                }

                // The bundler picks the router's web files on the web; Node would load the native ones.
                if (
                    typeof window !== 'undefined'
                    && request.startsWith('.')
                    && /[\\/]node_modules[\\/](?:expo-router|expo-linking)[\\/]/.test(importer)
                ) {
                    const webFile = `${resolve(importer, '..', request).replace(/\.js$/, '')}.web.js`;
                    if (existsSync(webFile)) return originalLoad.call(this, webFile, ...args.slice(1));
                }
            }

            return originalLoad.apply(this, args as []);
        };
    }

    if (Module._extensions) {
        for (const ext of ASSET_EXTENSIONS) {
            if (!Module._extensions[ext]) {
                Module._extensions[ext] = (mod, filename) => {
                    mod.exports = filename;
                };
            }
        }
    }

    (globalThis as Record<string, unknown>).require = (id: string): unknown => {
        if (id.startsWith('@/')) {
            return loadAlias(id);
        }
        return nodeRequire(id);
    };

    if (traceFile) {
        const flush = (suffix: string) => {
            try {
                writeFileSync(traceFile, [...recentLoads, suffix].join('\n'));
            } catch {
                // best effort only
            }
        };

        process.once('exit', () => flush('[exit]'));
        process.once('uncaughtException', (err) => {
            flush(`[uncaughtException] ${String((err as Error)?.stack ?? err)}`);
        });
        process.once('unhandledRejection', (err) => {
            flush(`[unhandledRejection] ${String((err as Error)?.stack ?? err)}`);
        });
    }
}
