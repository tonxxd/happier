import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react-test-renderer';
import { renderScreen, type TestGestureChain } from '@/dev/testkit';
import { installReactNativeWebMock } from '@/dev/testkit/mocks/reactNative';
import { installSessionAttachmentCommonModuleMocks } from '@/components/sessions/attachments/sessionAttachmentTestHelpers';

const actEnvironmentGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

type PreviewState =
    | { status: 'loaded'; uri: string; svgXml: string | null; error: null }
    | { status: 'error'; uri: null; svgXml: null; error: string };

const previewState = vi.hoisted(() => ({
    value: { status: 'loaded', uri: 'data:image/png;base64,.happier/uploads/messages/m1/file.png', svgXml: null, error: null } as PreviewState,
}));

installSessionAttachmentCommonModuleMocks({
    reactNative: installReactNativeWebMock({
        useWindowDimensions: () => ({ width: 900, height: 700 }),
        Keyboard: { dismiss: () => {} },
    }),
});

vi.mock('expo-image', () => ({
    Image: (props: Record<string, unknown>) => React.createElement('Image', props, null),
}));

vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock('@/components/sessions/files/content/imagePreview/useSessionImagePreview', () => ({
    useSessionImagePreview: (input: { enabled: boolean; filePath: string }) => {
        if (!input.enabled) {
            return { status: 'disabled', uri: null, error: null };
        }
        if (previewState.value.status === 'error') {
            return previewState.value;
        }
        return { ...previewState.value, uri: `data:image/png;base64,${input.filePath}` };
    },
}));

describe('AttachmentImagePreviewModal', () => {
    const previousActEnvironment = actEnvironmentGlobal.IS_REACT_ACT_ENVIRONMENT;

    beforeEach(() => {
        actEnvironmentGlobal.IS_REACT_ACT_ENVIRONMENT = true;
        previewState.value = { status: 'loaded', uri: 'data:image/png;base64,reset', svgXml: null, error: null };
    });

    afterEach(() => {
        actEnvironmentGlobal.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    });

    it('renders the current direct image with inline width and height sizing for expo-image', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        const setChrome = vi.fn();

        const screen = await renderScreen(<AttachmentImagePreviewModal
            onClose={() => {}}
            setChrome={setChrome}
            images={[
                { kind: 'direct', uri: 'blob:first', title: 'first.png' },
            ]}
            initialIndex={0}
        />);

        const image = screen.findByType('Image');
        expect(image.props.source).toEqual({ uri: 'blob:first' });
        expect(Array.isArray(image.props.style)).toBe(true);
        expect(image.props.style[0]).toEqual({ width: '100%', height: '100%' });
    });

    function findPan(screen: Awaited<ReturnType<typeof renderScreen>>): TestGestureChain {
        const queue = [screen.findByType('GestureDetector').props.gesture as TestGestureChain];
        while (queue.length > 0) {
            const gesture = queue.shift()!;
            if (gesture.__kind === 'pan') return gesture;
            queue.push(...(gesture.__gestures ?? []));
        }
        throw new Error('expected a pan gesture');
    }

    async function drag(screen: Awaited<ReturnType<typeof renderScreen>>, event: Readonly<{ translationX?: number; translationY?: number }>) {
        const { translationX = 0, translationY = 0 } = event;
        const at = (x: number, y: number, translation: Readonly<{ translationX: number; translationY: number }>) => ({
            absoluteX: 300 + x, absoluteY: 300 + y, velocityX: 0, velocityY: 0, ...translation,
        });
        const still = { translationX: 0, translationY: 0 };
        const slop = { x: Math.sign(translationX) * 8, y: Math.sign(translationY) * 8 };
        const end = at(slop.x + translationX, slop.y + translationY, { translationX, translationY });
        await act(async () => {
            const { onBegin, onStart, onUpdate, onEnd } = findPan(screen).__handlers;
            onBegin?.(at(0, 0, still));
            // The library restarts the translation once the finger has moved far enough to activate the pan.
            onStart?.(at(slop.x, slop.y, still));
            onUpdate?.(end);
            onEnd?.(end, true);
        });
    }

    const threeImages = [
        { kind: 'direct', uri: 'blob:first', title: 'first.png' },
        { kind: 'direct', uri: 'blob:second', title: 'second.png' },
        { kind: 'direct', uri: 'blob:third', title: 'third.png' },
    ] as const;

    it('fills the screen instead of opening in a card, with no arrows to step through images', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        const setChrome = vi.fn();
        const screen = await renderScreen(<AttachmentImagePreviewModal
            onClose={() => {}}
            setChrome={setChrome}
            images={threeImages}
            initialIndex={0}
        />);

        expect(setChrome).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'fullScreen', title: 'first.png' }));
        expect(screen.findAllByTestId('attachment-image-preview-previous')).toHaveLength(0);
        expect(screen.findAllByTestId('attachment-image-preview-next')).toHaveLength(0);
    });

    it('swipes to the next image and loads only the images beside the current one', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        const setChrome = vi.fn();
        const screen = await renderScreen(<AttachmentImagePreviewModal
            onClose={() => {}}
            setChrome={setChrome}
            images={threeImages}
            initialIndex={0}
        />);
        const loadedUris = () => screen.findAllByType('Image').map((image) => image.props.source.uri);

        expect(loadedUris()).toEqual(['blob:first', 'blob:second']);
        await drag(screen, { translationX: -400 });
        expect(loadedUris()).toEqual(['blob:first', 'blob:second', 'blob:third']);
        expect(setChrome).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'second.png' }));
    });

    it('closes when the image is pulled down, and from its close button', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        const onClose = vi.fn();
        const screen = await renderScreen(<AttachmentImagePreviewModal onClose={onClose} images={threeImages} initialIndex={1} />);

        await drag(screen, { translationY: 40 });
        expect(onClose).not.toHaveBeenCalled();
        await drag(screen, { translationY: 260 });
        expect(onClose).toHaveBeenCalledTimes(1);
        await screen.pressByTestIdAsync('attachment-image-preview-close');
        expect(onClose).toHaveBeenCalledTimes(2);
    });

    describe('trackpad and mouse wheel', () => {
        const listeners = new Map<string, (event: unknown) => void>();

        beforeEach(() => {
            listeners.clear();
            vi.stubGlobal('window', {
                addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
                removeEventListener: (type: string) => listeners.delete(type),
            });
        });

        afterEach(() => {
            vi.unstubAllGlobals();
        });

        async function openGallery() {
            const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
            return await renderScreen(<AttachmentImagePreviewModal onClose={() => {}} images={threeImages} initialIndex={0} />);
        }

        async function send(type: string, event: Record<string, unknown>) {
            const preventDefault = vi.fn();
            await act(async () => {
                listeners.get(type)?.({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, clientX: 450, clientY: 350, preventDefault, ...event });
            });
            return preventDefault;
        }

        it('keeps the page itself from zooming or scrolling behind the gallery', async () => {
            const screen = await openGallery();
            expect(await send('wheel', { ctrlKey: true, deltaY: -50 })).toHaveBeenCalled();
            expect(await send('wheel', { deltaY: 30 })).toHaveBeenCalled();
            expect(await send('gesturechange', { scale: 2 })).toHaveBeenCalled();
            await screen.unmount();
            expect([...listeners.keys()]).toEqual([]);
        });
    });

    it('renders session-backed images through the shared session preview hook', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        const setChrome = vi.fn();

        const screen = await renderScreen(<AttachmentImagePreviewModal
            onClose={() => {}}
            setChrome={setChrome}
            images={[
                {
                    kind: 'session-image',
                    title: 'from-transcript.png',
                    sessionId: 's1',
                    filePath: '.happier/uploads/messages/m1/file.png',
                    mimeType: 'image/png',
                    sizeBytes: 10,
                    cacheKey: 'hash',
                },
            ]}
            initialIndex={0}
        />);

        expect(screen.findByType('Image').props.source).toEqual({
            uri: 'data:image/png;base64,.happier/uploads/messages/m1/file.png',
        });
    });

    it('shows a generic localized error instead of raw preview details', async () => {
        const { AttachmentImagePreviewModal } = await import('./AttachmentImagePreviewModal');
        previewState.value = { status: 'error', uri: null, svgXml: null, error: 'internal disk path leaked' };
        const setChrome = vi.fn();

        const screen = await renderScreen(<AttachmentImagePreviewModal
            onClose={() => {}}
            setChrome={setChrome}
            images={[
                {
                    kind: 'session-image',
                    title: 'broken.png',
                    sessionId: 's1',
                    filePath: '.happier/uploads/messages/m1/file.png',
                    mimeType: 'image/png',
                    sizeBytes: 10,
                    cacheKey: 'hash',
                },
            ]}
            initialIndex={0}
        />);

        const textNodes = screen.findAll((node) => node.props?.children === 'common.error');
        expect(textNodes.length).toBeGreaterThan(0);
        expect(() => screen.find((node) => node.props?.children === 'internal disk path leaked')).toThrow();
    });
});
