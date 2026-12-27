import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';

import { createPartialStorageModuleMock, renderScreen, standardCleanup } from '@/dev/testkit';
import { settingsDefaults } from '@/sync/domains/settings/settings';
import type { MessageMeta } from '@/sync/domains/messages/messageMetaTypes';
import { deriveTranscriptInteraction } from '@/utils/sessions/deriveTranscriptInteraction';
import { installMessageViewCommonModuleMocks } from './messageViewTestHelpers';

// The daemon file transfer is the system boundary; everything above it is real.
const daemon = vi.hoisted(() => ({ files: new Set<string>(), requested: [] as string[] }));

type DownloadParams = Readonly<{
    request: Readonly<{ path: string }>;
    onInit?: ((init: Readonly<{ name: string; sizeBytes: number }>) => Promise<unknown>) | null;
    destination: Readonly<{ writeBytes: (bytes: Uint8Array) => Promise<void>; close: () => Promise<void> }>;
}>;

vi.mock('@/sync/domains/transfers/runtime/bulkTransferPipeline', () => ({
    downloadDaemonSessionFileToDestination: async (params: DownloadParams) => {
        const path = params.request.path;
        daemon.requested.push(path);
        if (!daemon.files.has(path)) return { ok: false, error: 'File not found' };
        await params.onInit?.({ name: path, sizeBytes: 3 });
        await params.destination.writeBytes(new Uint8Array([1, 2, 3]));
        await params.destination.close();
        return { ok: true, name: path, sizeBytes: 3 };
    },
}));

installMessageViewCommonModuleMocks({
    storage: async (importOriginal) => createPartialStorageModuleMock(importOriginal, {
        useSetting: (key: keyof typeof settingsDefaults) => settingsDefaults[key],
        useSessionWorkspacePath: () => '/work/app',
    }),
});

const STREAMING_META = { happierStreamSegmentV1: { v: 1, segmentKind: 'assistant', segmentLocalId: 'seg-1', segmentState: 'streaming', updatedAtMs: 1 } } as MessageMeta;

const tileId = (path: string) => `message-session-media-inline-image:${path}`;
const previewId = (path: string) => `message-session-media-inline-image-preview:${path}`;

async function renderAgentText(id: string, text: string, options: Readonly<{ isThinking?: boolean; isPublic?: boolean; meta?: MessageMeta }> = {}) {
    const { MessageView } = await import('./MessageView');
    const screen = await renderScreen(
        <MessageView
            sessionId="s1"
            metadata={null}
            message={{ kind: 'agent-text', id, localId: null, createdAt: 1, text, isThinking: options.isThinking, meta: options.meta }}
            interaction={deriveTranscriptInteraction(options.isPublic ? { kind: 'public' } : { kind: 'session', accessLevel: null, canApprovePermissions: true })}
        />,
    );
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    return screen;
}

describe('MessageView images referenced by an agent message', () => {
    const originalOS = Platform.OS;

    beforeEach(() => {
        Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }));
        daemon.files = new Set(['/shots/front.png', 'renders/side.png']);
        daemon.requested = [];
    });

    afterEach(() => {
        Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
        standardCleanup();
    });

    it('shows files the agent mentioned by path', async () => {
        const screen = await renderAgentText('mentioned', 'Saved to `/shots/front.png` and [side](renders/side.png).');

        expect(screen.findByTestId(previewId('/shots/front.png'))).not.toBeNull();
        expect(screen.findByTestId(previewId('renders/side.png'))).not.toBeNull();
    });

    it('stays silent for a mentioned path that cannot be loaded, but reports a broken embedded image', async () => {
        const screen = await renderAgentText('missing', 'I deleted `/shots/old.png`. ![Chart](/shots/chart.png)');

        expect(daemon.requested).toEqual(expect.arrayContaining(['/shots/old.png', '/shots/chart.png']));
        expect(screen.findByTestId(tileId('/shots/old.png'))).toBeNull();
        expect(screen.findByTestId(tileId('/shots/chart.png'))).not.toBeNull();
    });

    it.each([
        ['thinking', { isThinking: true }],
        ['public viewers', { isPublic: true }],
        ['a message that is still streaming', { meta: STREAMING_META }],
    ] as const)('does not read files for %s', async (name, options) => {
        const screen = await renderAgentText(`skip-${name}`, 'Saved to `/shots/front.png`', options);

        expect(daemon.requested).toEqual([]);
        expect(screen.findByTestId(tileId('/shots/front.png'))).toBeNull();
    });
});
