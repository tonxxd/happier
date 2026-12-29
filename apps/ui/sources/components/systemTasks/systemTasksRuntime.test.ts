import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/platform/tauri', () => ({
    isTauriDesktop: () => true,
    invokeTauri: vi.fn(),
    listenTauriEvent: vi.fn(async () => () => {}),
}));

describe('system task runner on the desktop app', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it.each([
        { setting: '', mode: 'tauri' },
        { setting: '0', mode: 'unavailable' },
    ])('runs tasks only when the build carries the setup helper ($setting)', async ({ setting, mode }) => {
        vi.stubEnv('EXPO_PUBLIC_HAPPIER_DESKTOP_LOCAL_SETUP_ENABLED', setting);
        const { getSystemTasksRunner } = await import('./systemTasksRuntime');

        expect(getSystemTasksRunner().mode).toBe(mode);
    });
});
