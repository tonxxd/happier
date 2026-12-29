import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const configPath = fileURLToPath(new URL('../../../metro.config.js', import.meta.url));
const SWITCH = 'EXPO_PUBLIC_USE_RN_FETCH';
const initial = process.env[SWITCH];

function loadMetroConfigWithSwitch(value: string | undefined): string | undefined {
    if (value === undefined) delete process.env[SWITCH];
    else process.env[SWITCH] = value;
    delete require.cache[require.resolve(configPath)];
    require(configPath);
    return process.env[SWITCH];
}

describe('metro.config native fetch', () => {
    afterEach(() => {
        delete require.cache[require.resolve(configPath)];
        if (initial === undefined) delete process.env[SWITCH];
        else process.env[SWITCH] = initial;
    });

    // Expo inlines this switch while Metro transforms its runtime, so every bundle (APK, update,
    // development) needs it. With Expo's fetch, a response body is a stream that React Native's
    // Response cannot hold, and every relay is rejected as unsupported.
    it('keeps React Native fetch in every bundle', () => {
        expect(loadMetroConfigWithSwitch(undefined)).toBe('1');
    });

    it('leaves an explicit choice alone', () => {
        expect(loadMetroConfigWithSwitch('0')).toBe('0');
    });
});
