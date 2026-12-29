import * as React from 'react';
import { Keyboard, Platform, Pressable, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { Image, type ImageLoadEventData } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { StyleSheet } from 'react-native-unistyles';
import { scheduleOnRN } from 'react-native-worklets';

import { useSessionImagePreview } from '@/components/sessions/files/content/imagePreview/useSessionImagePreview';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { Icon } from '@/components/ui/icons/Icon';
import { useChromeSafeAreaInsets } from '@/components/ui/layout/useChromeSafeAreaInsets';
import { SafeNativeSvgXml } from '@/components/ui/media/SafeNativeSvgXml';
import { resolveSlideTransitionSpring } from '@/components/ui/motion/slideTransitionTokens';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';
import type { CustomModalInjectedProps } from '@/modal';
import { t } from '@/text';

import { imageGalleryColors } from './imageGalleryColors';
import {
    clampImageOffset,
    clampImageScale,
    DOUBLE_TAP_IMAGE_SCALE,
    MIN_IMAGE_SCALE,
    resolveFittedLength,
    resolveOffsetAroundFocalPoint,
    resolvePageDrag,
    resolveSwipeTargetIndex,
    shouldDismissFromPull,
    type GallerySize,
} from './imageGalleryGeometry';
import { observeImageGalleryZoomInput } from './imageGalleryZoomInput';

export type AttachmentImagePreviewModalImage =
    | Readonly<{
        kind: 'direct';
        uri: string;
        title: string;
    }>
    | Readonly<{
        kind: 'session-image';
        title: string;
        sessionId: string;
        filePath: string;
        mimeType?: string;
        sizeBytes?: number;
        cacheKey?: string | null;
    }>;

type AttachmentImagePreviewModalProps = CustomModalInjectedProps & Readonly<{
    images: ReadonlyArray<AttachmentImagePreviewModalImage>;
    initialIndex?: number;
}>;

const UNKNOWN_SIZE: GallerySize = { width: 0, height: 0 };
const CLOSE_BUTTON_SIZE = Platform.OS === 'android' ? 48 : 44;

const stylesheet = StyleSheet.create(() => ({
    gallery: {
        flex: 1,
        alignSelf: 'stretch',
        overflow: 'hidden',
        // Without this the browser claims the drag as a page scroll or a page zoom.
        ...Platform.select({ web: { touchAction: 'none', userSelect: 'none', cursor: 'grab' } as object }),
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: imageGalleryColors.background,
    },
    row: {
        flex: 1,
    },
    page: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        // A mouse drag that starts on an <img> becomes the browser's own drag-and-drop and cancels the swipe.
        ...Platform.select({ web: { pointerEvents: 'none' } as const }),
    },
    image: {
        width: '100%',
        height: '100%',
    },
    centeredState: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        paddingHorizontal: 24,
    },
    centeredStateText: {
        color: imageGalleryColors.foreground,
        fontSize: 13,
        textAlign: 'center',
        ...Typography.default('regular'),
    },
    closeButton: {
        position: 'absolute',
        width: CLOSE_BUTTON_SIZE,
        height: CLOSE_BUTTON_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 999,
        backgroundColor: imageGalleryColors.control,
    },
    closeButtonPressed: {
        opacity: 0.7,
    },
}));

function GalleryImage(props: Readonly<{
    image: AttachmentImagePreviewModalImage;
    onNaturalSize: (size: GallerySize) => void;
}>) {
    const styles = stylesheet;
    const { image, onNaturalSize } = props;
    const sessionImage = image.kind === 'session-image' ? image : null;
    const preview = useSessionImagePreview({
        sessionId: sessionImage?.sessionId ?? '',
        filePath: sessionImage?.filePath ?? '',
        enabled: sessionImage !== null,
        cacheKey: sessionImage?.cacheKey ?? null,
        mimeType: sessionImage?.mimeType ?? null,
        sizeBytes: sessionImage?.sizeBytes ?? null,
    });
    const handleLoad = React.useCallback((event: ImageLoadEventData) => {
        const source = event?.source;
        if (source && source.width > 0 && source.height > 0) {
            onNaturalSize({ width: source.width, height: source.height });
        }
    }, [onNaturalSize]);

    if (image.kind === 'session-image' && preview.status !== 'loaded') {
        return (
            <View style={styles.centeredState}>
                {preview.status === 'error' ? (
                    <>
                        <Icon name="warning-circle" size={29} color={imageGalleryColors.foreground} />
                        <Text style={styles.centeredStateText}>{t('common.error')}</Text>
                    </>
                ) : (
                    <ActivitySpinner size="small" color={imageGalleryColors.foreground} />
                )}
            </View>
        );
    }

    if (Platform.OS !== 'web' && preview.status === 'loaded' && preview.svgXml) {
        return <SafeNativeSvgXml xml={preview.svgXml} width="100%" height="100%" />;
    }

    return (
        <Image
            accessibilityRole="image"
            accessibilityLabel={image.title}
            source={{ uri: image.kind === 'direct' ? image.uri : preview.uri ?? undefined }}
            style={[{ width: '100%', height: '100%' }, styles.image]}
            contentFit="contain"
            onLoad={handleLoad}
        />
    );
}

type GalleryZoom = Readonly<{
    index: SharedValue<number>;
    scale: SharedValue<number>;
    x: SharedValue<number>;
    y: SharedValue<number>;
    naturalSize: SharedValue<GallerySize>;
}>;

const GalleryPage = React.memo(function GalleryPage(props: Readonly<{
    image: AttachmentImagePreviewModalImage;
    index: number;
    active: boolean;
    width: number;
    zoom: GalleryZoom;
}>) {
    const styles = stylesheet;
    const { active, index, zoom } = props;
    const [naturalSize, setNaturalSize] = React.useState<GallerySize>(UNKNOWN_SIZE);

    React.useEffect(() => {
        if (active) zoom.naturalSize.value = naturalSize;
    }, [active, naturalSize, zoom.naturalSize]);

    const zoomStyle = useAnimatedStyle(() => {
        const zoomed = zoom.index.value === index;
        return {
            transform: [
                { translateX: zoomed ? zoom.x.value : 0 },
                { translateY: zoomed ? zoom.y.value : 0 },
                { scale: zoomed ? zoom.scale.value : MIN_IMAGE_SCALE },
            ],
        };
    });

    return (
        <Animated.View
            accessibilityElementsHidden={!active}
            importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
            style={[styles.page, { left: index * props.width, width: props.width }, zoomStyle]}
        >
            <GalleryImage image={props.image} onNaturalSize={setNaturalSize} />
        </Animated.View>
    );
});

/** Full-screen gallery: swipe between images, pinch or double-tap to zoom, pull away to close. */
export const AttachmentImagePreviewModal = React.memo(function AttachmentImagePreviewModal(props: AttachmentImagePreviewModalProps) {
    const styles = stylesheet;
    const { images, onClose, setChrome } = props;
    const insets = useChromeSafeAreaInsets();
    const reducedMotion = useReducedMotionPreference();
    const windowSize = useWindowDimensions();
    const [viewport, setViewport] = React.useState<GallerySize>({ width: windowSize.width, height: windowSize.height });
    const count = images.length;
    const [currentIndex, setCurrentIndex] = React.useState(() => (
        Math.max(0, Math.min(props.initialIndex ?? 0, count - 1))
    ));

    const index = useSharedValue(currentIndex);
    const rowX = useSharedValue(-currentIndex * viewport.width);
    const pullY = useSharedValue(0);
    const scale = useSharedValue(MIN_IMAGE_SCALE);
    const imageX = useSharedValue(0);
    const imageY = useSharedValue(0);
    const naturalSize = useSharedValue<GallerySize>(UNKNOWN_SIZE);
    const touchDownX = useSharedValue(0);
    const touchDownY = useSharedValue(0);
    const panStartX = useSharedValue(0);
    const panStartY = useSharedValue(0);
    const pageDrag = useSharedValue(0);
    const panIsPull = useSharedValue(false);
    const pinchStartScale = useSharedValue(MIN_IMAGE_SCALE);
    const pinchStartX = useSharedValue(0);
    const pinchStartY = useSharedValue(0);
    const zoom = React.useMemo<GalleryZoom>(() => ({
        index, scale, x: imageX, y: imageY, naturalSize,
    }), [imageX, imageY, index, naturalSize, scale]);

    const title = images[currentIndex]?.title ?? '';
    React.useLayoutEffect(() => {
        setChrome?.({ kind: 'fullScreen', title });
    }, [setChrome, title]);

    React.useEffect(() => {
        Keyboard.dismiss();
    }, []);

    const handleLayout = React.useCallback((event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width <= 0 || height <= 0) return;
        setViewport((current) => (current.width === width && current.height === height ? current : { width, height }));
        // A rotation keeps the image that was on screen on screen.
        rowX.value = -index.value * width;
    }, [index, rowX]);

    const spring = resolveSlideTransitionSpring('compact', { reducedMotion });
    const showImage = React.useCallback((target: number) => {
        if (target < 0 || target >= count) return;
        index.value = target;
        scale.value = MIN_IMAGE_SCALE;
        imageX.value = 0;
        imageY.value = 0;
        rowX.value = withSpring(-target * viewport.width, spring);
        setCurrentIndex(target);
    }, [count, imageX, imageY, index, rowX, scale, spring, viewport.width]);

    const gesture = React.useMemo(() => {
        const settleImage = (toScale: number, x: number, y: number) => {
            'worklet';
            const natural = naturalSize.value;
            scale.value = withSpring(toScale, spring);
            imageX.value = withSpring(clampImageOffset({
                offset: x,
                scale: toScale,
                fittedLength: resolveFittedLength({ axis: 'width', natural, viewport }),
                viewportLength: viewport.width,
            }), spring);
            imageY.value = withSpring(clampImageOffset({
                offset: y,
                scale: toScale,
                fittedLength: resolveFittedLength({ axis: 'height', natural, viewport }),
                viewportLength: viewport.height,
            }), spring);
        };

        const pan = Gesture.Pan()
            .maxPointers(1)
            .minDistance(8)
            .onBegin((event) => {
                'worklet';
                touchDownX.value = event.absoluteX;
                touchDownY.value = event.absoluteY;
            })
            .onStart((event) => {
                'worklet';
                panStartX.value = imageX.value;
                panStartY.value = imageY.value;
                pageDrag.value = 0;
                // The translation restarts at zero on activation, so the direction is read from the touch itself.
                panIsPull.value = scale.value <= MIN_IMAGE_SCALE
                    && Math.abs(event.absoluteY - touchDownY.value) > Math.abs(event.absoluteX - touchDownX.value);
            })
            .onUpdate((event) => {
                'worklet';
                if (panIsPull.value) {
                    pullY.value = event.translationY;
                    return;
                }
                const natural = naturalSize.value;
                const wantedX = panStartX.value + event.translationX;
                // What the image cannot absorb moves the row, so a zoomed photo hands over at its edge.
                imageX.value = clampImageOffset({
                    offset: wantedX,
                    scale: scale.value,
                    fittedLength: resolveFittedLength({ axis: 'width', natural, viewport }),
                    viewportLength: viewport.width,
                });
                imageY.value = clampImageOffset({
                    offset: panStartY.value + event.translationY,
                    scale: scale.value,
                    fittedLength: resolveFittedLength({ axis: 'height', natural, viewport }),
                    viewportLength: viewport.height,
                });
                pageDrag.value = wantedX - imageX.value;
                rowX.value = -index.value * viewport.width
                    + resolvePageDrag({ drag: pageDrag.value, index: index.value, count });
            })
            .onEnd((event) => {
                'worklet';
                if (panIsPull.value) {
                    if (shouldDismissFromPull({
                        distance: pullY.value,
                        velocity: event.velocityY,
                        viewportHeight: viewport.height,
                    })) {
                        scheduleOnRN(onClose);
                        return;
                    }
                    pullY.value = withSpring(0, spring);
                    return;
                }
                const target = resolveSwipeTargetIndex({
                    drag: pageDrag.value,
                    velocity: event.velocityX,
                    pageWidth: viewport.width,
                    index: index.value,
                    count,
                });
                if (target === index.value) {
                    rowX.value = withSpring(-target * viewport.width, spring);
                    return;
                }
                scheduleOnRN(showImage, target);
            });

        const pinch = Gesture.Pinch()
            .onStart(() => {
                'worklet';
                pinchStartScale.value = scale.value;
                pinchStartX.value = imageX.value;
                pinchStartY.value = imageY.value;
            })
            .onUpdate((event) => {
                'worklet';
                const nextScale = clampImageScale(pinchStartScale.value * event.scale);
                imageX.value = resolveOffsetAroundFocalPoint({
                    offset: pinchStartX.value,
                    focal: event.focalX - viewport.width / 2,
                    fromScale: pinchStartScale.value,
                    toScale: nextScale,
                });
                imageY.value = resolveOffsetAroundFocalPoint({
                    offset: pinchStartY.value,
                    focal: event.focalY - viewport.height / 2,
                    fromScale: pinchStartScale.value,
                    toScale: nextScale,
                });
                scale.value = nextScale;
            })
            .onEnd(() => {
                'worklet';
                settleImage(scale.value, imageX.value, imageY.value);
            });

        const doubleTap = Gesture.Tap()
            .numberOfTaps(2)
            .onEnd((event, success) => {
                'worklet';
                if (!success) return;
                if (scale.value > MIN_IMAGE_SCALE) {
                    settleImage(MIN_IMAGE_SCALE, 0, 0);
                    return;
                }
                const zoomAround = (offset: number, focal: number) => resolveOffsetAroundFocalPoint({
                    offset, focal, fromScale: MIN_IMAGE_SCALE, toScale: DOUBLE_TAP_IMAGE_SCALE,
                });
                settleImage(
                    DOUBLE_TAP_IMAGE_SCALE,
                    zoomAround(0, event.x - viewport.width / 2),
                    zoomAround(0, event.y - viewport.height / 2),
                );
            });

        return Gesture.Simultaneous(pan, pinch, doubleTap);
    }, [
        count, imageX, imageY, index, naturalSize, onClose, pageDrag, panIsPull, panStartX, panStartY,
        pinchStartScale, pinchStartX, pinchStartY, pullY, rowX, scale, showImage, spring, touchDownX, touchDownY, viewport,
    ]);

    React.useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.addEventListener) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'ArrowLeft') showImage(index.value - 1);
            if (event.key === 'ArrowRight') showImage(index.value + 1);
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [index, showImage]);

    React.useEffect(() => {
        if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.addEventListener) return;
        const placeImage = (toScale: number, x: number, y: number) => {
            const natural = naturalSize.value;
            scale.value = toScale;
            imageX.value = clampImageOffset({
                offset: x,
                scale: toScale,
                fittedLength: resolveFittedLength({ axis: 'width', natural, viewport }),
                viewportLength: viewport.width,
            });
            imageY.value = clampImageOffset({
                offset: y,
                scale: toScale,
                fittedLength: resolveFittedLength({ axis: 'height', natural, viewport }),
                viewportLength: viewport.height,
            });
        };
        // The gallery fills the window, so window coordinates are gallery coordinates.
        return observeImageGalleryZoomInput(window, {
            onZoom: ({ factor, x, y }) => {
                const fromScale = scale.value;
                const toScale = clampImageScale(fromScale * factor);
                placeImage(
                    toScale,
                    resolveOffsetAroundFocalPoint({ offset: imageX.value, focal: x - viewport.width / 2, fromScale, toScale }),
                    resolveOffsetAroundFocalPoint({ offset: imageY.value, focal: y - viewport.height / 2, fromScale, toScale }),
                );
            },
            onPan: ({ x, y }) => placeImage(scale.value, imageX.value + x, imageY.value + y),
        });
    }, [imageX, imageY, naturalSize, scale, viewport]);

    const rowStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: rowX.value }, { translateY: pullY.value }],
    }));
    const viewportHeight = viewport.height;
    const backdropStyle = useAnimatedStyle(() => ({
        opacity: 1 - Math.min(0.7, Math.abs(pullY.value) / Math.max(1, viewportHeight)),
    }));

    if (count === 0) return null;

    return (
        <View
            testID="attachment-image-preview-modal"
            style={styles.gallery}
            onLayout={handleLayout}
            accessibilityActions={count > 1 ? [
                { name: 'increment', label: t('common.next') },
                { name: 'decrement', label: t('common.previous') },
            ] : undefined}
            onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'increment') showImage(currentIndex + 1);
                if (event.nativeEvent.actionName === 'decrement') showImage(currentIndex - 1);
            }}
        >
            <Animated.View pointerEvents="none" style={[styles.backdrop, backdropStyle]} />
            <GestureDetector gesture={gesture}>
                <Animated.View testID="attachment-image-preview-surface" collapsable={false} style={[styles.gallery]}>
                    <Animated.View style={[styles.row, rowStyle]}>
                        {images.map((image, imageIndex) => (
                            // Only the current image and its neighbours are loaded; a swipe never lands on a blank page.
                            Math.abs(imageIndex - currentIndex) <= 1 ? (
                                <GalleryPage
                                    key={imageIndex}
                                    image={image}
                                    index={imageIndex}
                                    active={imageIndex === currentIndex}
                                    width={viewport.width}
                                    zoom={zoom}
                                />
                            ) : null
                        ))}
                    </Animated.View>
                </Animated.View>
            </GestureDetector>
            <Pressable
                testID="attachment-image-preview-close"
                accessibilityRole="button"
                accessibilityLabel={t('common.close')}
                onPress={onClose}
                style={({ pressed }) => [
                    styles.closeButton,
                    { top: insets.top + 8, right: insets.right + 8 },
                    pressed ? styles.closeButtonPressed : null,
                ]}
            >
                <Icon name="x" size={20} color={imageGalleryColors.foreground} />
            </Pressable>
        </View>
    );
});
