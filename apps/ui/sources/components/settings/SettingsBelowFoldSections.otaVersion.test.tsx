import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderScreen, standardCleanup } from '@/dev/testkit';
import { UPDATES_ROUTE } from '@/components/updates/updatesRoute';
import { t } from '@/text';
import { lightTheme } from '@/theme';

const updates = vi.hoisted(() => ({
    isEmbeddedLaunch: false,
    updateId: '01a2c1d8-44b5-7f46-a37a-0cc56d9ef92e' as string | null,
    createdAt: new Date('2026-12-29T12:48:25.781Z') as Date | null,
    isUpdatePending: false,
}));
const platform = vi.hoisted(() => ({ OS: 'android' }));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    const base = await createReactNativeWebMock();
    return { ...base, Platform: { get OS() { return platform.OS; }, select: (choices: any) => choices[platform.OS] ?? choices.default } };
});
vi.mock('expo-updates', () => ({
    get isEmbeddedLaunch() { return updates.isEmbeddedLaunch; },
    get updateId() { return updates.updateId; },
    get createdAt() { return updates.createdAt; },
    channel: 'production',
    runtimeVersion: 'lite-test',
    useUpdates: () => ({ isUpdatePending: updates.isUpdatePending }),
    checkForUpdateAsync: async () => ({ isAvailable: false }),
}));
vi.mock('@/hooks/server/useFeatureEnabled', () => ({ useFeatureEnabled: () => true }));
vi.mock('@/components/settings/plans/usePlanSurfaceVisibility', () => ({ usePlanSurfaceVisibility: () => ({ supporter: false }) }));
vi.mock('@/components/ui/lists/Item', () => ({ Item: (props: any) => React.createElement('Item', props) }));

const push = vi.fn();

async function renderAbout() {
    const { SettingsBelowFoldSections } = await import('./SettingsBelowFoldSections');
    const props = {
        appVersion: '0.2.29',
        stage: 4,
        router: { push },
        theme: lightTheme,
        handleGitHub: vi.fn(),
        handleReportIssue: vi.fn(),
        handleVersionClick: vi.fn(),
    } as unknown as React.ComponentProps<typeof SettingsBelowFoldSections>;
    const screen = await renderScreen(<SettingsBelowFoldSections {...props} />);
    return screen.findAllByType('Item' as any).map((item: any) => item.props);
}

describe('Settings over-the-air version', () => {
    afterEach(() => {
        standardCleanup();
        push.mockClear();
        platform.OS = 'android';
        Object.assign(updates, { isEmbeddedLaunch: false, isUpdatePending: false });
    });

    it('shows the running update directly below the app version and opens Updates', async () => {
        const items = await renderAbout();
        const version = items.findIndex((item) => item.title === t('common.version'));
        const ota = items[version + 1];

        expect(ota.testID).toBe('settings-ota-version-item');
        expect(ota.subtitle).toContain('01a2c1d8');
        expect(ota.subtitle).toContain('2026');
        expect(ota.detail).toBeUndefined();

        await act(async () => { ota.onPress(); });
        expect(push).toHaveBeenCalledWith(UPDATES_ROUTE);
    });

    it('says none is running when the app started from the code inside the APK', async () => {
        updates.isEmbeddedLaunch = true;
        const ota = (await renderAbout()).find((item) => item.testID === 'settings-ota-version-item');
        expect(ota?.subtitle).toBe(t('settings.otaUpdateNone'));
    });

    it('says when a downloaded update is waiting for a restart', async () => {
        updates.isUpdatePending = true;
        const ota = (await renderAbout()).find((item) => item.testID === 'settings-ota-version-item');
        expect(ota?.subtitle).toContain(t('settings.otaUpdatePending'));
    });

    it('is absent where the app is not updated over the air', async () => {
        platform.OS = 'web';
        expect((await renderAbout()).some((item) => item.testID === 'settings-ota-version-item')).toBe(false);
    });
});
