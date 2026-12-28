import * as React from 'react';
import { Pressable } from 'react-native';

import type { AgentInputExtraActionChip } from '@/components/sessions/agentInput/agentInputContracts';
import { Icon } from '@/components/ui/icons/Icon';
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import { hapticsLight } from '@/components/ui/theme/haptics';
import { t } from '@/text';
import { AGENT_INPUT_CHIP_ICON_SIZE_PX, AGENT_INPUT_CHIP_ICON_STYLE, AGENT_INPUT_MENU_ICON_SIZE_PX } from './agentInputChipIconMetrics';

const GOAL_COMMAND = '/goal';

/** Turns the draft into a goal command, keeping whatever was already typed as the objective. */
export function toGoalCommandPrompt(prompt: string): string {
    const text = prompt.trimStart();
    const alreadyGoal = text.split(/\s/, 1)[0]?.toLowerCase() === GOAL_COMMAND;
    return alreadyGoal ? prompt : `${GOAL_COMMAND} ${text}`;
}

/**
 * Goal control for a session that does not exist yet. There is no runtime to hold a goal, so it
 * writes the engine's own `/goal` command into the draft; the started session shows the full chip.
 */
export function createNewSessionGoalActionChip(params: Readonly<{
    getPrompt: () => string;
    setPrompt: (prompt: string) => void;
}>): AgentInputExtraActionChip {
    const startGoal = () => {
        hapticsLight();
        params.setPrompt(toGoalCommandPrompt(params.getPrompt()));
    };
    return {
        key: 'new-session-goal',
        controlId: 'goal',
        labelPolicy: 'auto-hide',
        collapsedAction: ({ tint, dismiss }) => ({
            id: 'goal',
            label: t('session.workState.goal.set'),
            icon: normalizeNodeForView(<Icon name="target" size={AGENT_INPUT_MENU_ICON_SIZE_PX} color={tint} />),
            onPress: () => {
                dismiss();
                startGoal();
            },
        }),
        render: ({ chipStyle, iconColor }) => (
            <Pressable
                testID="agent-input-goal-chip"
                accessibilityRole="button"
                accessibilityLabel={t('session.workState.goal.set')}
                onPress={startGoal}
                hitSlop={{ top: 8, bottom: 10, left: 4, right: 4 }}
                style={({ pressed }) => chipStyle(Boolean(pressed))}
            >
                {normalizeNodeForView(<Icon name="target" color={iconColor} size={AGENT_INPUT_CHIP_ICON_SIZE_PX} style={AGENT_INPUT_CHIP_ICON_STYLE} />)}
            </Pressable>
        ),
    };
}
