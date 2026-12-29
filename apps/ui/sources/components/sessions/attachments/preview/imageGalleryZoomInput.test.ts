import { describe, expect, it, vi } from 'vitest';

import { observeImageGalleryZoomInput } from './imageGalleryZoomInput';

function setup() {
    const target = new EventTarget();
    const onZoom = vi.fn();
    const onPan = vi.fn();
    const stop = observeImageGalleryZoomInput(target, { onZoom, onPan });
    const send = (type: string, fields: Record<string, unknown>) => {
        const event = Object.assign(new Event(type, { cancelable: true }), {
            deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, clientX: 40, clientY: 30, ...fields,
        });
        target.dispatchEvent(event);
        return event;
    };
    return { onPan, onZoom, send, stop };
}

describe('observeImageGalleryZoomInput', () => {
    it('zooms around the pointer when the trackpad is pinched in Chromium', () => {
        const { onPan, onZoom, send } = setup();
        const event = send('wheel', { ctrlKey: true, deltaY: -10 });
        send('wheel', { ctrlKey: true, deltaY: 10 });

        expect(event.defaultPrevented).toBe(true);
        const [zoomIn, zoomOut] = onZoom.mock.calls.map(([input]) => input);
        expect(zoomIn).toMatchObject({ x: 40, y: 30 });
        expect(zoomIn.factor).toBeGreaterThan(1);
        // Pinching back out returns to where it started.
        expect(zoomIn.factor * zoomOut.factor).toBeCloseTo(1);
        expect(onPan).not.toHaveBeenCalled();
    });

    it('zooms by the change since the last event when the trackpad is pinched in WebKit, as in the Mac app', () => {
        const { onZoom, send } = setup();
        send('gesturestart', { scale: 1 });
        send('gesturechange', { scale: 1.5 });
        const event = send('gesturechange', { scale: 3 });
        send('gestureend', { scale: 3 });
        send('gesturestart', { scale: 1 });
        send('gesturechange', { scale: 2 });

        expect(event.defaultPrevented).toBe(true);
        expect(onZoom.mock.calls.map(([input]) => input.factor)).toEqual([1.5, 2, 2]);
    });

    it('scrolls the image with two fingers, and treats a wheel that counts lines like one that counts pixels', () => {
        const { onPan, onZoom, send } = setup();
        send('wheel', { deltaX: 5, deltaY: 12 });
        send('wheel', { deltaY: 3, deltaMode: 1 });

        expect(onPan.mock.calls.map(([input]) => input)).toEqual([{ x: -5, y: -12 }, { x: -0, y: -48 }]);
        expect(onZoom).not.toHaveBeenCalled();
    });

    it('stops listening', () => {
        const { onPan, onZoom, send, stop } = setup();
        stop();
        send('wheel', { ctrlKey: true, deltaY: -10 });
        send('gesturechange', { scale: 2 });
        expect(onZoom).not.toHaveBeenCalled();
        expect(onPan).not.toHaveBeenCalled();
    });
});
