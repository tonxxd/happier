import * as React from 'react';
import { Pressable, View, type View as ViewInstance } from 'react-native';

import type { AgentId } from '@/agents/catalog/catalog';
import { AgentIcon } from '@/agents/registry/AgentIcon';
import { getAgentPickerIconScale } from '@/agents/registry/registryUi';
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import { MarqueeText } from '@/components/ui/text/MarqueeText';
import { ICON_LABEL_OPTICAL_NUDGE_STYLE } from '@/components/ui/icons/iconOpticalAlignment';

const AGENT_CHIP_LOGO_SLOT_SIZE = 16;
const AGENT_CHIP_LOGO_SIZE = 16;
const AGENT_CHIP_LOGO_SLOT_STYLE = {
    width: AGENT_CHIP_LOGO_SLOT_SIZE,
    height: AGENT_CHIP_LOGO_SLOT_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
} as const;
// A model name can be any length, so this chip gives up width before its row does.
const AGENT_CHIP_SHRINK_STYLE = { flexShrink: 1, minWidth: 0 } as const;

/** Enough to read a cut-off name without the toolbar moving forever. */
const AGENT_CHIP_NAME_ROUND_TRIPS = 2;

type AgentSelectionActionChipParams = Readonly<{
    anchorRef: React.RefObject<ViewInstance | null>;
    agentId: AgentId | null;
    agentName?: string | null;
    tint: string;
    showLabel: boolean;
    label: string;
    chipStyle: (pressed: boolean) => any;
    textStyle: any;
    onPress: () => void;
    onIntent?: () => void;
}>;

export function createAgentSelectionActionChip(params: AgentSelectionActionChipParams): React.ReactNode {
    return <AgentSelectionActionChip key="agent" {...params} />;
}

function AgentSelectionActionChip(params: AgentSelectionActionChipParams) {
    const [presses, setPresses] = React.useState(0);
    const testID = 'agent-input-agent-chip';
    const iconScale = params.agentId ? getAgentPickerIconScale(params.agentId) : 1;
    return (
        <Pressable
            ref={params.anchorRef}
            testID={testID}
            onPress={() => {
                setPresses((count) => count + 1);
                params.onPress();
            }}
            onHoverIn={params.onIntent}
            onPressIn={params.onIntent}
            onFocus={params.onIntent}
            hitSlop={{ top: 5, bottom: 10, left: 0, right: 0 }}
            style={(state) => [params.chipStyle(state.pressed), AGENT_CHIP_SHRINK_STYLE]}
        >
            <View style={AGENT_CHIP_LOGO_SLOT_STYLE}>
                {normalizeNodeForView(
                    <AgentIcon
                        agentId={params.agentId}
                        customAgentName={params.agentName}
                        size={AGENT_CHIP_LOGO_SIZE}
                        color={params.tint}
                        // Composed, not replaced: the brand scale is per-agent optical correction,
                        // the translate is the shared text-baseline nudge every chip glyph gets.
                        style={{ transform: [{ scale: iconScale }, ...ICON_LABEL_OPTICAL_NUDGE_STYLE.transform] }}
                        testID="agent-input-agent-chip-logo"
                    />,
                )}
            </View>
            {params.showLabel ? (
                <MarqueeText repeat={AGENT_CHIP_NAME_ROUND_TRIPS} playToken={presses} textStyle={params.textStyle}>{params.label}</MarqueeText>
            ) : null}
        </Pressable>
    );
}
