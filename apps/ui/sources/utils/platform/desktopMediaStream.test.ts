import { beforeEach, describe, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => ({
    invoke: vi.fn(async (_command: string, _args?: unknown) => undefined),
    invokeWithBytes: vi.fn(async (_command: string, _bytes: Uint8Array, _headers: Record<string, string>) => undefined),
    emit: null as null | ((payload: unknown) => void),
}));
vi.mock('@/utils/platform/tauri', () => ({
    invokeTauri: tauri.invoke,
    invokeTauriWithBytes: tauri.invokeWithBytes,
    listenTauriEvent: async (_event: string, handler: (payload: unknown) => void) => { tauri.emit = handler; return () => undefined; },
}));
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (path: string, scheme: string) => `${scheme}://localhost/${path}` }));

const { openDesktopMediaStream } = await import('./desktopMediaStream');

describe('openDesktopMediaStream', () => {
    beforeEach(() => { tauri.invoke.mockClear(); tauri.invokeWithBytes.mockClear(); });

    it('answers the reads of the player with the bytes of its own file', async () => {
        const readRange = vi.fn(async (offset: number, length: number) => new Uint8Array(length).fill(offset));
        const stream = await openDesktopMediaStream({ sizeBytes: 100, mimeType: 'video/mp4', readRange });
        const streamId = stream.uri.replace('happier-media://localhost/', '');
        expect(tauri.invoke).toHaveBeenCalledWith('desktop_media_stream_open', { streamId, sizeBytes: 100, mimeType: 'video/mp4' });

        tauri.emit?.({ readId: '7', streamId, offset: 3, length: 2 });
        await vi.waitFor(() => expect(tauri.invokeWithBytes).toHaveBeenCalledWith(
            'desktop_media_stream_respond', new Uint8Array([3, 3]), { 'x-happier-read-id': '7' },
        ));

        readRange.mockRejectedValueOnce(new Error('offline'));
        tauri.emit?.({ readId: '8', streamId, offset: 0, length: 2 });
        await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledWith('desktop_media_stream_fail', { readId: '8' }));

        await stream.close();
        tauri.emit?.({ readId: '9', streamId, offset: 0, length: 2 });
        await vi.waitFor(() => expect(tauri.invoke).toHaveBeenCalledWith('desktop_media_stream_fail', { readId: '9' }));
    });
});
