import * as React from 'react';
import { StyleSheet } from 'react-native';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDeferred, renderScreen } from '@/dev/testkit';
import { dispatchEscapeToLayerStack, ESCAPE_LAYER_PRIORITIES, registerEscapeLayer } from '@/keyboard/escape';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const boundary = vi.hoisted(() => ({
    settings: {} as Record<string, unknown>,
    granted: true,
    recorderStop: vi.fn(async () => {}),
    fetch: vi.fn(),
    push: vi.fn(),
    alert: vi.fn(),
    recorderOptions: vi.fn(),
    metering: -160,
}));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({ Platform: { OS: 'android', select: (values: any) => values.android ?? values.default } });
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});
vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});
vi.mock('@/modal', async () => {
    const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
    return createModalModuleMock({ spies: { alert: boundary.alert } }).module;
});
vi.mock('expo-router', async () => {
    const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
    return createExpoRouterMock({ router: { push: boundary.push } }).module;
});
vi.mock('expo-audio', () => ({
    RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } },
    AudioModule: {
        AudioRecorder: class {
            constructor(options: unknown) { boundary.recorderOptions(options); }
            uri = 'file:///recording.m4a';
            getStatus = () => ({ metering: boundary.metering });
            prepareToRecordAsync = async () => {};
            record = () => {};
            stop = boundary.recorderStop;
        },
    },
}));
vi.mock('@/utils/platform/microphonePermissions', () => ({
    requestMicrophonePermission: async () => ({ granted: boundary.granted }),
    showMicrophonePermissionDeniedAlert: vi.fn(),
}));
vi.mock('@/utils/system/runtimeFetch', () => ({ runtimeFetch: boundary.fetch }));
vi.mock('@/sync/domains/state/storage', () => ({ storage: { getState: () => ({ settings: boundary.settings }) } }));
vi.mock('@/sync/sync', () => ({ sync: { decryptSecretValue: () => 'key' } }));

function useSttServer(baseUrl: string | null) {
    const stt = { provider: 'device', openaiCompat: { baseUrl, apiKey: { _isSecretValue: true }, model: 'gpt-4o-transcribe' } };
    boundary.settings = { voice: { providerId: 'off', adapters: { local_conversation: { stt }, local_direct: { stt } } } };
}

async function renderButton() {
    const { AgentInputDictationButton } = await import('./AgentInputDictationButton');
    const onTranscript = vi.fn();
    const onRecordingChange = vi.fn();
    const screen = await renderScreen(<AgentInputDictationButton onTranscript={onTranscript} onRecordingChange={onRecordingChange} />);
    const button = () => screen.findByTestId('agent-input-dictation')!;
    return { screen, onTranscript, onRecordingChange, button, press: () => screen.pressByTestIdAsync('agent-input-dictation') };
}

describe('AgentInputDictationButton', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        boundary.granted = true;
        useSttServer('https://speech.example');
    });

    it('records on the first tap and inserts the transcript on the second, with voice mode off', async () => {
        const response = createDeferred<unknown>();
        boundary.fetch.mockReturnValue(response.promise);
        const { button, onTranscript, press } = await renderButton();

        await press();
        expect(button().props.accessibilityLabel).toBe('settingsVoice.dictation.stop');
        expect(boundary.fetch).not.toHaveBeenCalled();

        await press();
        expect(button().props.accessibilityState).toEqual({ disabled: true, busy: true });
        expect(boundary.fetch.mock.calls[0]?.[0]).toBe('https://speech.example/v1/audio/transcriptions');
        const request = boundary.fetch.mock.calls[0]?.[1];
        expect(request.headers.Authorization).toBe('Bearer key');
        expect(request.body.get('model')).toBe('gpt-4o-transcribe');

        await act(async () => { response.resolve({ ok: true, json: async () => ({ text: ' Fix the login bug. ' }) }); });
        expect(onTranscript).toHaveBeenCalledWith('Fix the login bug.');
        expect(button().props.accessibilityLabel).toBe('settingsVoice.dictation.start');
    });

    it('throws the recording away on Escape, ahead of whatever else Escape would close', async () => {
        const closeDialog = vi.fn();
        const unregister = registerEscapeLayer({ priority: ESCAPE_LAYER_PRIORITIES.modal, allowEditableTarget: true, onEscape: closeDialog });
        const { button, onTranscript, press } = await renderButton();
        await press();

        await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
        expect(button().props.accessibilityLabel).toBe('settingsVoice.dictation.start');
        expect(boundary.recorderStop).toHaveBeenCalledTimes(1);
        expect(boundary.fetch).not.toHaveBeenCalled();
        expect(onTranscript).not.toHaveBeenCalled();
        expect(closeDialog).not.toHaveBeenCalled();

        await act(async () => { dispatchEscapeToLayerStack({ key: 'Escape' }); });
        expect(closeDialog).toHaveBeenCalledTimes(1);
        unregister();
    });

    it('opens the speech-to-text settings when no server is set', async () => {
        useSttServer(null);
        const { button, press } = await renderButton();
        await press();
        expect(boundary.push).toHaveBeenCalledWith('/settings/dictation');
        expect(button().props.accessibilityLabel).toBe('settingsVoice.dictation.start');
    });

    it('says why a transcription failed and is ready again', async () => {
        boundary.fetch.mockResolvedValue({ ok: false, status: 401 });
        const { button, onTranscript, press } = await renderButton();
        await press();
        await press();
        expect(boundary.alert).toHaveBeenCalledWith('settingsVoice.dictation.title', 'voiceSurface.errors.sttAuthFailed');
        expect(onTranscript).not.toHaveBeenCalled();
        expect(button().props.accessibilityState).toEqual({ disabled: false, busy: false });
    });

    it('returns to idle when the microphone is refused', async () => {
        boundary.granted = false;
        const { button, press } = await renderButton();
        await press();
        expect(button().props.accessibilityLabel).toBe('settingsVoice.dictation.start');
    });

    it('stops and discards the recording when the composer goes away', async () => {
        const { press, screen } = await renderButton();
        await press();
        await screen.unmount();
        expect(boundary.recorderStop).toHaveBeenCalledTimes(1);
        expect(boundary.fetch).not.toHaveBeenCalled();
    });

    it('draws how loud the microphone hears you while it records, and only then', async () => {
        vi.useFakeTimers();
        try {
            boundary.fetch.mockResolvedValue({ ok: true, json: async () => ({ text: 'hi' }) });
            const { onRecordingChange, press, screen } = await renderButton();
            expect(screen.findByTestId('agent-input-dictation-waveform')).toBeNull();

            await press();
            expect(boundary.recorderOptions).toHaveBeenCalledWith(expect.objectContaining({ isMeteringEnabled: true }));
            expect(onRecordingChange).toHaveBeenLastCalledWith(true);
            const bars = screen.findByTestId('agent-input-dictation-bars')!;
            await act(async () => { bars.props.onLayout({ nativeEvent: { layout: { width: 60, height: 32 } } }); });
            const heights = () => screen.findAllByTestId('agent-input-dictation-bar')
                .map((bar) => Number(StyleSheet.flatten(bar.props.style).height));

            boundary.metering = -160;
            await act(async () => { vi.advanceTimersByTime(80); });
            const silent = heights().at(-1)!;
            boundary.metering = -6;
            await act(async () => { vi.advanceTimersByTime(80); });
            const [previous, loud] = heights().slice(-2);
            expect(loud).toBeGreaterThan(silent * 4);
            expect(previous).toBe(silent);

            await act(async () => { vi.advanceTimersByTime(65_000); });
            expect(screen.getTextContent()).toContain('1:05');

            await press();
            expect(onRecordingChange).toHaveBeenLastCalledWith(false);
            expect(screen.findByTestId('agent-input-dictation-waveform')).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});
