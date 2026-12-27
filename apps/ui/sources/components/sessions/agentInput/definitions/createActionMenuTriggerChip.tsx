import * as React from 'react';
import { Pressable, type View } from 'react-native';

import { t } from '@/text';
import { Icon } from '@/components/ui/icons/Icon';
import { AGENT_INPUT_CHIP_ICON_SIZE_PX, AGENT_INPUT_CHIP_ICON_STYLE } from './agentInputChipIconMetrics';

export function createActionMenuTriggerChip(params: Readonly<{
    anchorRef: React.RefObject<View | null>;
    tint: string;
    chipStyle: (pressed: boolean) => any;
    onPress: () => void;
}>): React.ReactNode {
    return (
        <Pressable
            ref={params.anchorRef}
            key="action-menu"
            testID="agent-input-action-menu-button"
            accessibilityRole="button"
            accessibilityLabel={t('agentInput.actionMenu.title')}
            onPress={params.onPress}
            hitSlop={{ top: 5, bottom: 10, left: 0, right: 0 }}
            style={(state) => params.chipStyle(state.pressed)}
        >
            <Icon name="dots-three" size={AGENT_INPUT_CHIP_ICON_SIZE_PX} color={params.tint} style={AGENT_INPUT_CHIP_ICON_STYLE} />
        </Pressable>
    );
}
