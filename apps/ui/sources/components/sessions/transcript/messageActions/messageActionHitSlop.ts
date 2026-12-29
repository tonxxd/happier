import { Platform, type Insets } from 'react-native';

/**
 * Touch reach of one message action button. The buttons sit 6px apart, so each may reach only half
 * of that gap sideways: with a wider reach the later sibling lies on top, and a tap on the fork
 * icon entered selection mode. Above and below there is nothing to compete with.
 */
const NATIVE_HIT_SLOP: Insets = { top: 15, bottom: 15, left: 3, right: 3 };

export function resolveMessageActionHitSlop(): Insets | undefined {
    return Platform.OS === 'web' ? undefined : NATIVE_HIT_SLOP;
}
