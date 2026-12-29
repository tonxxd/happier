import { getConfig } from '@expo/config';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const nodeRequire = createRequire(import.meta.url);

/** Reads `app.config.js` the way a build does: in a process of its own, without the test runtime's `require`. */
export function readExpoConfig(...[projectRoot, options]: Parameters<typeof getConfig>): ReturnType<typeof getConfig> {
    // Expo evaluates the file as an ES module first and falls back when `require` does not exist there.
    // The test runtime's global `require` would answer instead, from the wrong folder.
    const globals = globalThis as { require?: unknown };
    const testRuntimeRequire = globals.require;
    delete globals.require;
    // Expo keeps the evaluated file cached within one process.
    delete nodeRequire.cache[join(projectRoot, 'app.config.js')];
    try {
        return getConfig(projectRoot, options);
    } finally {
        globals.require = testRuntimeRequire;
    }
}
