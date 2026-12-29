import { parseBooleanEnv } from '@happier-dev/protocol';

import { isTauriDesktop } from '@/utils/platform/tauri';

/**
 * Whether this build carries the setup helper (`hsetup`), the only thing that can install, move or
 * stop this computer's Happier command line and background service. A desktop build may ship without
 * it, for a computer whose service is managed elsewhere; the app then only connects to relays.
 */
export function buildIncludesDesktopSetupHelper(): boolean {
    return parseBooleanEnv(process.env.EXPO_PUBLIC_HAPPIER_DESKTOP_LOCAL_SETUP_ENABLED, true);
}

/** Whether the app can describe and change "this computer": the desktop app, with the helper. */
export function isDesktopLocalSetupAvailable(): boolean {
    return isTauriDesktop() && buildIncludesDesktopSetupHelper();
}
