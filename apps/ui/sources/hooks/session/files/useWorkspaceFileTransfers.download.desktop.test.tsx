import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit';
import { installSessionFilesHookCommonModuleMocks } from './sessionFilesHookTestHelpers';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
    download: vi.fn(),
    confirm: vi.fn(async () => true),
    save: { writeBytes: vi.fn(async () => {}), finish: vi.fn(async () => '/Users/me/Downloads/film.mp4'), abort: vi.fn(async () => {}) },
    begin: vi.fn(),
    reveal: vi.fn(async () => {}),
}));

installSessionFilesHookCommonModuleMocks();
vi.mock('@/sync/domains/transfers/runtime/bulkTransferPipeline', () => ({ downloadDaemonSessionFileToDestination: mocks.download }));
vi.mock('@/sync/ops', () => ({ sessionStatFile: vi.fn() }));
vi.mock('@/modal', () => ({ Modal: { confirm: mocks.confirm } }));
vi.mock('@/utils/platform/tauri', () => ({ isTauriDesktop: () => true }));
vi.mock('@/utils/platform/desktopFileSave', () => ({ beginDesktopFileSave: mocks.begin, revealDesktopSavedFile: mocks.reveal }));

function serveFile(sizeBytes: number) {
    mocks.download.mockImplementation(async (params: any) => {
        const refused = await params.onInit({ name: 'film.mp4', sizeBytes });
        if (refused) return { ok: false, error: refused.error };
        await params.destination.writeBytes(new Uint8Array([1, 2]));
        await params.destination.close();
        return { ok: true, name: 'film.mp4', sizeBytes };
    });
}

async function download() {
    const { useWorkspaceFileTransfers } = await import('./useWorkspaceFileTransfers');
    let api: ReturnType<typeof useWorkspaceFileTransfers> | null = null;
    function Test() { api = useWorkspaceFileTransfers({ sessionId: 'session-1' }); return null; }
    await renderScreen(<Test />);
    let result: unknown;
    await act(async () => { result = await api!.startDownload({ path: 'film.mp4', asZip: false }); });
    return result;
}

describe('useWorkspaceFileTransfers in the desktop app', () => {
    beforeEach(() => {
        for (const mock of [mocks.download, mocks.confirm, mocks.begin, mocks.reveal, mocks.save.writeBytes, mocks.save.finish, mocks.save.abort]) mock.mockClear();
        mocks.begin.mockResolvedValue(mocks.save);
        mocks.confirm.mockResolvedValue(true);
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('saves to Downloads and offers to show the file', async () => {
        serveFile(1000);
        expect(await download()).toEqual({ ok: true });
        expect(mocks.begin).toHaveBeenCalledWith('film.mp4');
        expect(mocks.save.writeBytes).toHaveBeenCalledWith(new Uint8Array([1, 2]));
        expect(mocks.save.finish).toHaveBeenCalledTimes(1);
        expect(mocks.save.abort).not.toHaveBeenCalled();
        expect(mocks.confirm).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(mocks.reveal).toHaveBeenCalledWith('/Users/me/Downloads/film.mp4'));
    });

    it('asks before a large file, and only then', async () => {
        serveFile(3 * 1024 * 1024 * 1024);
        mocks.confirm.mockResolvedValueOnce(false);
        expect(await download()).toMatchObject({ ok: false, canceled: true });
        expect(mocks.begin).not.toHaveBeenCalled();

        expect(await download()).toEqual({ ok: true });
        expect(mocks.save.finish).toHaveBeenCalledTimes(1);
    });
});
