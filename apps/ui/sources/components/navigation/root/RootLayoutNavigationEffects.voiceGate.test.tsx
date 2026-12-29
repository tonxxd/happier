import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushHookEffects, renderScreen, standardCleanup } from '@/dev/testkit';
import { settingsDefaults, type Settings } from '@/sync/domains/settings/settings';
import { storage } from '@/sync/domains/state/storageStore';

const applySettings = vi.hoisted(() => vi.fn());

vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ pathname: '/', segments: ['(app)'] }).module;
});
vi.mock('@/auth/context/AuthContext', () => ({
    useAuth: () => ({ isAuthenticated: true, refreshFromActiveServer: vi.fn(async () => {}) }),
}));
vi.mock('@/activity/notifications/runtime/useNotificationResponseRouting', () => ({ useNotificationResponseRouting: () => {} }));
// The relay does not offer Happier Voice.
vi.mock('@/hooks/server/useHappierVoiceSupport', () => ({ useHappierVoiceSupport: () => false }));
vi.mock('@/sync/runtime/getSyncSingleton', () => ({ getSyncSingleton: () => ({ applySettings }) }));

const happierVoice: Settings['voice'] = {
    ...settingsDefaults.voice,
    providerId: 'realtime_elevenlabs',
    adapters: {
        ...settingsDefaults.voice.adapters,
        realtime_elevenlabs: { ...settingsDefaults.voice.adapters.realtime_elevenlabs, billingMode: 'happier' },
    },
};

function withDictation(voice: Settings['voice'], baseUrl: string): Settings['voice'] {
    const local = voice.adapters.local_conversation;
    return {
        ...voice,
        adapters: {
            ...voice.adapters,
            local_conversation: { ...local, stt: { ...local.stt, openaiCompat: { ...local.stt.openaiCompat, baseUrl } } },
        },
    };
}

async function mount() {
    const { RootLayoutNavigationEffects } = await import('./RootLayoutNavigationEffects');
    await renderScreen(<RootLayoutNavigationEffects />);
    await flushHookEffects();
}

describe('RootLayoutNavigationEffects voice gate', () => {
    beforeEach(() => {
        applySettings.mockClear();
    });
    afterEach(() => {
        standardCleanup();
        storage.setState({ settings: settingsDefaults, settingsVersion: null });
    });

    it('does not save this device\'s default voice settings before the account\'s own have been read', async () => {
        storage.setState({ settings: { ...settingsDefaults, voice: happierVoice }, settingsVersion: null });

        await mount();
        expect(applySettings).not.toHaveBeenCalled();

        // The account turned voice off and set up dictation on another device.
        const accountVoice = withDictation({ ...happierVoice, providerId: 'off' }, 'https://speech.example');
        await act(async () => {
            storage.setState({ settings: { ...settingsDefaults, voice: accountVoice }, settingsVersion: 7 });
        });
        await flushHookEffects();
        expect(applySettings).not.toHaveBeenCalled();
    });

    it('turns Happier Voice off for an account that uses it, keeping its dictation settings', async () => {
        storage.setState({ settings: { ...settingsDefaults, voice: happierVoice }, settingsVersion: null });
        await mount();

        const accountVoice = withDictation(happierVoice, 'https://speech.example');
        await act(async () => {
            storage.setState({ settings: { ...settingsDefaults, voice: accountVoice }, settingsVersion: 7 });
        });
        await flushHookEffects();

        expect(applySettings).toHaveBeenCalledTimes(1);
        expect(applySettings.mock.calls[0]![0]).toEqual({ voice: { ...accountVoice, providerId: 'off' } });
    });
});
