import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);

type MetroPatchTestGlobals = {
    __workletsModuleProxy?: {
        propagateModuleUpdate: ReturnType<typeof vi.fn>;
    };
    globalEvalWithSourceUrl?: ReturnType<typeof vi.fn>;
    __hmrEvalCount?: number;
    _WORKLETS_BUNDLE_MODE_ENABLED?: boolean;
    WebSocket?: typeof WebSocket;
};

function getMetroPatchTestGlobals(): typeof globalThis & MetroPatchTestGlobals {
    return globalThis as typeof globalThis & MetroPatchTestGlobals;
}

function getRepoRoot(): string {
    return join(__dirname, '..', '..', '..', '..', '..');
}

function createTempFixtureDir(prefix: string): string {
    return mkdtempSync(join(tmpdir(), prefix));
}

function readPatch(packageName: string): Readonly<{ fileName: string; contents: string }> {
    const patchDir = join(getRepoRoot(), 'apps/ui/patches');
    const fileNames = readdirSync(patchDir).filter((name) => name.startsWith(`${packageName}+`));
    if (fileNames.length !== 1) throw new Error(`Expected one ${packageName} patch, found ${fileNames.length}`);
    return { fileName: fileNames[0]!, contents: readFileSync(join(patchDir, fileNames[0]!), 'utf8') };
}

/** Copies the installed package into the fixture and takes our patch back out of it. */
function installUnpatchedPackage(rootDir: string, packageName: string): void {
    const installedDir = dirname(require.resolve(`${packageName}/package.json`));
    cpSync(installedDir, join(rootDir, 'node_modules', packageName), {
        recursive: true,
        filter: (source) => !source.slice(installedDir.length).includes('node_modules'),
    });
    const { version } = JSON.parse(readFileSync(join(installedDir, 'package.json'), 'utf8')) as { version: string };
    writeFileSync(join(rootDir, 'package.json'), JSON.stringify({ dependencies: { [packageName]: version } }));

    const result = spawnSync(
        'git',
        ['apply', '--reverse', '--unsafe-paths', join(getRepoRoot(), 'apps/ui/patches', readPatch(packageName).fileName)],
        { cwd: rootDir, encoding: 'utf8' },
    );
    if (result.status !== 0) {
        throw new Error(`The installed ${packageName} is not patched: ${result.stderr || result.stdout}`);
    }
}

function applyPatchPackage(rootDir: string, patchContentsByFile: Record<string, string>): void {
    const patchDir = join(rootDir, 'patches');
    mkdirSync(patchDir, { recursive: true });
    for (const [fileName, contents] of Object.entries(patchContentsByFile)) {
        writeFileSync(join(patchDir, fileName), contents);
    }

    const result = spawnSync(
        process.execPath,
        [require.resolve('patch-package/dist/index.js'), '--patch-dir', 'patches'],
        {
            cwd: rootDir,
            encoding: 'utf8',
        },
    );

    if (result.status !== 0) {
        throw new Error(`patch-package failed: ${result.stderr || result.stdout}`);
    }
}

describe('apps/ui patch-package Metro worklets patches', () => {
    const fixtureDirs: string[] = [];

    afterEach(() => {
        const testGlobals = getMetroPatchTestGlobals();
        while (fixtureDirs.length > 0) {
            const fixtureDir = fixtureDirs.pop();
            if (fixtureDir) {
                rmSync(fixtureDir, { recursive: true, force: true });
            }
        }
        vi.restoreAllMocks();
        Reflect.deleteProperty(testGlobals, '__workletsModuleProxy');
        Reflect.deleteProperty(testGlobals, 'globalEvalWithSourceUrl');
        Reflect.deleteProperty(testGlobals, 'WebSocket');
        Reflect.deleteProperty(testGlobals, '__hmrEvalCount');
        Reflect.deleteProperty(testGlobals, '_WORKLETS_BUNDLE_MODE_ENABLED');
    });

    it('hashes generated worklet files from both supported layouts using stable file content', () => {
        const patchContents = readPatch('metro').contents;

        expect(patchContents).toContain('react-native-worklets/.worklets/');
        expect(patchContents).toContain('react-native-worklets/__generatedWorklets/');
        expect(patchContents).not.toContain('performance.now()');
        expect(patchContents).toMatch(/readFileSync|promises\.readFile|fs\.readFileSync/u);
        expect(patchContents).toContain('createHash("sha1")');
    });

    it('applies the Metro worklets hash patch through patch-package', () => {
        const fixtureDir = createTempFixtureDir('happier-ui-metro-patch-package-');
        fixtureDirs.push(fixtureDir);

        installUnpatchedPackage(fixtureDir, 'metro');
        const graphPath = join(fixtureDir, 'node_modules/metro/src/node-haste/DependencyGraph.js');
        expect(readFileSync(graphPath, 'utf8')).not.toContain('react-native-worklets/');

        const patch = readPatch('metro');
        applyPatchPackage(fixtureDir, { [patch.fileName]: patch.contents });

        const patched = readFileSync(graphPath, 'utf8');
        expect(patched).toContain('react-native-worklets/.worklets/');
        expect(patched).toContain('react-native-worklets/__generatedWorklets/');
    });

    it('continues normal HMR eval when the worklets update hook throws', () => {
        const fixtureDir = createTempFixtureDir('happier-ui-metro-runtime-patch-');
        fixtureDirs.push(fixtureDir);

        installUnpatchedPackage(fixtureDir, 'metro-runtime');
        const patch = readPatch('metro-runtime');
        applyPatchPackage(fixtureDir, { [patch.fileName]: patch.contents });

        const hmrClientModulePath = join(
            fixtureDir,
            'node_modules/metro-runtime/src/modules/HMRClient.js',
        );
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const HMRClient = require(hmrClientModulePath) as new (url: string) => {
            _ws: { onmessage: (message: { data: string }) => void };
            enable(): void;
        };

        const testGlobals = getMetroPatchTestGlobals();
        testGlobals.WebSocket = class {
            onopen?: () => void;
            onerror?: (error: unknown) => void;
            onclose?: (event: unknown) => void;
            onmessage?: (message: { data: string }) => void;

            constructor(_url: string) {}

            close() {}

            send(_message: string) {}
        } as unknown as typeof WebSocket;
        testGlobals._WORKLETS_BUNDLE_MODE_ENABLED = true;
        testGlobals.__workletsModuleProxy = {
            propagateModuleUpdate: vi.fn(() => {
                throw new Error('worklets hook failed');
            }),
        };
        testGlobals.globalEvalWithSourceUrl = vi.fn(() => {
            testGlobals.__hmrEvalCount = (testGlobals.__hmrEvalCount ?? 0) + 1;
        });

        const client = new HMRClient('ws://localhost:19000');
        client.enable();

        expect(() => {
            client._ws.onmessage({
                data: JSON.stringify({
                    type: 'update',
                    body: {
                        added: [],
                        modified: [
                            {
                                module: [1, 'globalThis.__hmrEvalCount = 999;', {}],
                                sourceURL: 'http://localhost:8081/index.bundle?platform=web',
                            },
                        ],
                        deleted: [],
                    },
                }),
            });
        }).not.toThrow();

        expect(testGlobals.__workletsModuleProxy?.propagateModuleUpdate).toHaveBeenCalledTimes(1);
        expect(testGlobals.globalEvalWithSourceUrl).toHaveBeenCalledTimes(1);
        expect(testGlobals.__hmrEvalCount).toBe(1);
    });
});
