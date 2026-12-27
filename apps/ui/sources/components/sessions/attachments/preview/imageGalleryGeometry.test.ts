import { describe, expect, it } from 'vitest';

import {
    clampImageOffset,
    resolveFittedLength,
    resolveOffsetAroundFocalPoint,
    resolveSwipeTargetIndex,
} from './imageGalleryGeometry';

describe('imageGalleryGeometry', () => {
    it('moves one image on a long drag or a quick flick, and stays put on a small drag', () => {
        const base = { pageWidth: 400, index: 1, count: 3 };
        expect(resolveSwipeTargetIndex({ ...base, drag: -160, velocity: 0 })).toBe(2);
        expect(resolveSwipeTargetIndex({ ...base, drag: 160, velocity: 0 })).toBe(0);
        expect(resolveSwipeTargetIndex({ ...base, drag: -30, velocity: -900 })).toBe(2);
        expect(resolveSwipeTargetIndex({ ...base, drag: -30, velocity: 0 })).toBe(1);
        // Letting go while already moving back means "never mind".
        expect(resolveSwipeTargetIndex({ ...base, drag: -160, velocity: 900 })).toBe(1);
    });

    it('never swipes past the first or last image', () => {
        expect(resolveSwipeTargetIndex({ drag: 300, velocity: 2000, pageWidth: 400, index: 0, count: 3 })).toBe(0);
        expect(resolveSwipeTargetIndex({ drag: -300, velocity: -2000, pageWidth: 400, index: 2, count: 3 })).toBe(2);
    });

    it('only lets a zoomed image move until its own edge reaches the screen edge', () => {
        // A 400pt wide image at 2x hangs 200pt over each side of a 400pt screen.
        expect(clampImageOffset({ offset: 500, scale: 2, fittedLength: 400, viewportLength: 400 })).toBe(200);
        expect(clampImageOffset({ offset: -500, scale: 2, fittedLength: 400, viewportLength: 400 })).toBe(-200);
        // A letterboxed axis that still fits on screen stays centred.
        expect(clampImageOffset({ offset: 80, scale: 2, fittedLength: 300, viewportLength: 800 })).toBe(0);
    });

    it('measures a wide image by its letterboxed height, not the screen height', () => {
        const natural = { width: 1000, height: 500 };
        const viewport = { width: 400, height: 800 };
        expect(resolveFittedLength({ axis: 'width', natural, viewport })).toBe(400);
        expect(resolveFittedLength({ axis: 'height', natural, viewport })).toBe(200);
        expect(resolveFittedLength({ axis: 'height', natural: { width: 0, height: 0 }, viewport })).toBe(800);
    });

    it('keeps the point under the fingers in place while zooming', () => {
        const offset = resolveOffsetAroundFocalPoint({ offset: 0, focal: 100, fromScale: 1, toScale: 3 });
        // The image point that sat at 100 is still at 100 after scaling by 3.
        expect(offset + 100 * 3).toBe(100);
    });
});
