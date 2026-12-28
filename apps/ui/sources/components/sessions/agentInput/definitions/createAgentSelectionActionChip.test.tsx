import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderScreen } from '@/dev/testkit';

import { createAgentSelectionActionChip } from './createAgentSelectionActionChip';

vi.mock('@/agents/registry/AgentIcon', () => ({
    AgentIcon: () => null,
}));

vi.mock('@/agents/registry/registryUi', () => ({
    getAgentPickerIconScale: () => 1,
}));

describe('createAgentSelectionActionChip', () => {
    it('routes pointer, focus, and touch approach through one intent owner', async () => {
        const onIntent = vi.fn();
        const onPress = vi.fn();
        const screen = await renderScreen(<>{createAgentSelectionActionChip({
            anchorRef: React.createRef(),
            agentId: 'codex',
            tint: 'currentColor',
            showLabel: true,
            label: 'Codex',
            chipStyle: () => null,
            textStyle: null,
            onPress,
            onIntent,
        })}</>);
        const chip = screen.findByTestId('agent-input-agent-chip')!;

        chip.props.onHoverIn?.();
        chip.props.onFocus?.();
        chip.props.onPressIn?.();
        await screen.pressByTestIdAsync('agent-input-agent-chip');

        expect(onPress).toHaveBeenCalledTimes(1);
        expect(onIntent).toHaveBeenCalledTimes(3);
    });
});
