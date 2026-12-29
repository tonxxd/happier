import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => {
  const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
  return createReactNativeWebMock({ Platform: { OS: 'web', select: (values: any) => values.web ?? values.default } });
});
vi.mock('expo-audio', () => ({ RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } } }));

// The Mac shell's HTTP client: requests leave from the app itself, so no CORS answer is needed.
const desktopFetch = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: desktopFetch }));

const stt = { provider: 'openai_compat', openaiCompat: { baseUrl: 'https://speech.example', apiKey: null, model: 'gpt-4o-transcribe' } };
const settings = { voice: { providerId: 'off', adapters: { local_conversation: { stt } } } };
const answer = { ok: true, status: 200, json: async () => ({ text: ' Fix the login bug. ' }) };

function recordedAs(type: string) {
  const webFetch = vi.fn(async (input: unknown) => (String(input).startsWith('blob:') ? { blob: async () => new Blob(['sound'], { type }) } : answer));
  vi.stubGlobal('fetch', webFetch);
  return { sentByWebPage: () => webFetch.mock.calls.map(([input]) => String(input)).filter((url) => !url.startsWith('blob:')) };
}

async function transcribe(timeoutMs?: number) {
  const { transcribeRecordedAudioWithHttpStt } = await import('./HttpSttController');
  return transcribeRecordedAudioWithHttpStt({ uri: 'blob:recording', settings, timeoutMs });
}

describe('transcribeRecordedAudioWithHttpStt on web and desktop', () => {
  beforeEach(() => {
    desktopFetch.mockReset().mockResolvedValue(answer);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uploads through the desktop app, because a speech server need not accept web pages', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async () => null });
    const { sentByWebPage } = recordedAs('audio/mp4');

    await expect(transcribe()).resolves.toBe('Fix the login bug.');
    expect(desktopFetch.mock.calls[0]?.[0]).toBe('https://speech.example/v1/audio/transcriptions');
    // Safari's engine records MP4; servers pick the decoder from the file name.
    expect(desktopFetch.mock.calls[0]?.[1].body.get('file').name).toBe('recording.m4a');
    expect(sentByWebPage()).toEqual([]);
  });

  it('reports a timeout when the desktop app cancels the upload', async () => {
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async () => null });
    recordedAs('audio/mp4');
    desktopFetch.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('Request cancelled')));
    }));

    await expect(transcribe(20)).rejects.toThrow('stt_timeout');
  });

  it('uploads from the page itself in a browser', async () => {
    const { sentByWebPage } = recordedAs('audio/webm;codecs=opus');

    await expect(transcribe()).resolves.toBe('Fix the login bug.');
    expect(sentByWebPage()).toEqual(['https://speech.example/v1/audio/transcriptions']);
    expect(desktopFetch).not.toHaveBeenCalled();
  });
});
