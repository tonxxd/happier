import * as React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnistyles } from 'react-native-unistyles';

import { TranscriptFirstPaintPlaceholder } from '@/components/sessions/transcript/TranscriptFirstPaintPlaceholder';
import { useReducedMotionPreference } from '@/hooks/ui/useReducedMotionPreference';
import { useHeaderHeight } from '@/utils/platform/responsive';

/**
 * The chat skeleton for a session route that cannot mount its session screen yet. It keeps the
 * header's space free, so the skeleton does not move when the screen takes over.
 */
export const SessionRouteLoadingSkeleton = React.memo(function SessionRouteLoadingSkeleton() {
    const { theme } = useUnistyles();
    const insets = useSafeAreaInsets();
    const headerHeight = useHeaderHeight();
    const reducedMotion = useReducedMotionPreference();
    return (
        <View
            testID="session-route-loading"
            style={{ flex: 1, paddingTop: insets.top + headerHeight, backgroundColor: theme.colors.surface.base }}
        >
            <View style={{ flex: 1 }}>
                <TranscriptFirstPaintPlaceholder reducedMotion={reducedMotion} />
            </View>
        </View>
    );
});
