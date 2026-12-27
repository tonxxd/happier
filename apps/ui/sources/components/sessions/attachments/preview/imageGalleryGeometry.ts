/**
 * Geometry of the full-screen image gallery. Offsets are measured from the centre of the screen.
 * Every function runs inside gesture worklets.
 */

export type GallerySize = Readonly<{ width: number; height: number }>;

export const MIN_IMAGE_SCALE = 1;
export const MAX_IMAGE_SCALE = 6;
export const DOUBLE_TAP_IMAGE_SCALE = 2.5;

const SWIPE_DISTANCE_RATIO = 0.3;
const FLICK_VELOCITY_PX_PER_S = 500;
const EDGE_RESISTANCE = 0.35;
const DISMISS_DISTANCE_RATIO = 0.18;
const DISMISS_VELOCITY_PX_PER_S = 1000;

/** Length of one axis of the image once it is fitted inside the screen at scale 1. */
export function resolveFittedLength(params: Readonly<{
    axis: 'width' | 'height';
    natural: GallerySize;
    viewport: GallerySize;
}>): number {
    'worklet';
    const { axis, natural, viewport } = params;
    if (natural.width <= 0 || natural.height <= 0) return viewport[axis];
    const fit = Math.min(viewport.width / natural.width, viewport.height / natural.height);
    return natural[axis] * fit;
}

/** Keeps a zoomed image from being dragged past its own edge. */
export function clampImageOffset(params: Readonly<{
    offset: number;
    scale: number;
    fittedLength: number;
    viewportLength: number;
}>): number {
    'worklet';
    const limit = Math.max(0, (params.fittedLength * params.scale - params.viewportLength) / 2);
    // `+ 0` turns the -0 of a centred axis into a plain 0.
    return Math.min(limit, Math.max(-limit, params.offset)) + 0;
}

export function clampImageScale(scale: number): number {
    'worklet';
    return Math.min(MAX_IMAGE_SCALE, Math.max(MIN_IMAGE_SCALE, scale));
}

/** The offset that keeps the image point under `focal` where it is while the scale changes. */
export function resolveOffsetAroundFocalPoint(params: Readonly<{
    offset: number;
    focal: number;
    fromScale: number;
    toScale: number;
}>): number {
    'worklet';
    return params.focal - (params.focal - params.offset) * (params.toScale / params.fromScale);
}

/** The row follows the finger, and resists where there is no further image. */
export function resolvePageDrag(params: Readonly<{ drag: number; index: number; count: number }>): number {
    'worklet';
    const pullsPastEdge = (params.drag > 0 && params.index === 0)
        || (params.drag < 0 && params.index === params.count - 1);
    return pullsPastEdge ? params.drag * EDGE_RESISTANCE : params.drag;
}

export function resolveSwipeTargetIndex(params: Readonly<{
    drag: number;
    velocity: number;
    pageWidth: number;
    index: number;
    count: number;
}>): number {
    'worklet';
    const { drag, velocity, index, count } = params;
    if (drag === 0) return index;
    const flicked = Math.abs(velocity) >= FLICK_VELOCITY_PX_PER_S;
    if (flicked && Math.sign(velocity) !== Math.sign(drag)) return index;
    if (!flicked && Math.abs(drag) < params.pageWidth * SWIPE_DISTANCE_RATIO) return index;
    return Math.min(count - 1, Math.max(0, index - Math.sign(drag)));
}

export function shouldDismissFromPull(params: Readonly<{
    distance: number;
    velocity: number;
    viewportHeight: number;
}>): boolean {
    'worklet';
    const { distance, velocity } = params;
    if (Math.abs(velocity) >= DISMISS_VELOCITY_PX_PER_S) return Math.sign(velocity) === Math.sign(distance);
    return Math.abs(distance) >= params.viewportHeight * DISMISS_DISTANCE_RATIO;
}
