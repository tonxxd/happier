/**
 * Trackpad and mouse wheel input for the full-screen gallery. Touch pinches arrive as pointers and belong
 * to the gesture handler; a trackpad pinch never does. Chromium reports it as a wheel with `ctrlKey`,
 * WebKit (Safari and the Mac app) as `gesture*` events.
 */

const WHEEL_ZOOM_PER_PIXEL = 0.01;
const PIXELS_PER_WHEEL_LINE = 16;

export type ImageGalleryZoomInputHandlers = Readonly<{
    onZoom: (input: Readonly<{ factor: number; x: number; y: number }>) => void;
    onPan: (input: Readonly<{ x: number; y: number }>) => void;
}>;

type WebKitGestureEvent = Event & Readonly<{ scale: number; clientX: number; clientY: number }>;

export function observeImageGalleryZoomInput(
    target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
    handlers: ImageGalleryZoomInputHandlers,
): () => void {
    let previousScale = 1;

    const handleWheel = (raw: Event) => {
        const event = raw as WheelEvent;
        event.preventDefault();
        const unit = event.deltaMode === 1 ? PIXELS_PER_WHEEL_LINE : 1;
        if (event.ctrlKey || event.metaKey) {
            handlers.onZoom({
                factor: Math.exp(-event.deltaY * unit * WHEEL_ZOOM_PER_PIXEL),
                x: event.clientX,
                y: event.clientY,
            });
            return;
        }
        handlers.onPan({ x: -event.deltaX * unit, y: -event.deltaY * unit });
    };
    const handleGestureStart = (event: Event) => {
        event.preventDefault();
        previousScale = 1;
    };
    const handleGestureChange = (raw: Event) => {
        const event = raw as WebKitGestureEvent;
        event.preventDefault();
        // On an iPhone or iPad the same pinch also arrives as touches, which the gesture handler already follows.
        if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return;
        if (!(event.scale > 0)) return;
        handlers.onZoom({ factor: event.scale / previousScale, x: event.clientX, y: event.clientY });
        previousScale = event.scale;
    };

    const options = { capture: true, passive: false } as const;
    target.addEventListener('wheel', handleWheel, options);
    target.addEventListener('gesturestart', handleGestureStart, options);
    target.addEventListener('gesturechange', handleGestureChange, options);
    return () => {
        target.removeEventListener('wheel', handleWheel, options);
        target.removeEventListener('gesturestart', handleGestureStart, options);
        target.removeEventListener('gesturechange', handleGestureChange, options);
    };
}
