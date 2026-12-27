import React from 'react';
import { View } from 'react-native';
import { describe, expect, it } from 'vitest';

import { renderScreen } from '@/dev/testkit';
import { measureNativeLayout } from '@/dev/testkit/render/measureNativeLayout';
import { installAgentInputCommonModuleMocks } from '../agentInputTestHelpers';

installAgentInputCommonModuleMocks();

describe('AgentInputChipPickerPanel layout', () => {
    it('keeps newly focused tall details scrollable within the split column', async () => {
        const { AgentInputChipPickerPanel } = await import('./AgentInputChipPickerPanel');
        const screen = await renderScreen(
            <AgentInputChipPickerPanel
                title="Pick"
                maxHeight={400}
                options={[
                    {
                        id: 'one',
                        label: 'One',
                        detailContent: <View testID="detail-overflow-content" style={{ height: 800 }} />,
                    },
                    { id: 'two', label: 'Two', detailDescription: 'Feature checkout' },
                ]}
                selectedOptionId="two"
                onSelect={() => {}}
                onRequestClose={() => {}}
            />,
        );

        expect(screen.findByTestId('detail-overflow-content')).toBeNull();
        await screen.pressByTestIdAsync('agent-input-chip-picker.option:one');

        const panel = screen.findByTestId('agent-input-chip-picker');
        const scroller = screen.findByTestId('agent-input-chip-picker.detail-scroll');
        const content = screen.findByTestId('detail-overflow-content');
        expect(panel).toBeTruthy();
        expect(scroller).toBeTruthy();
        expect(content).toBeTruthy();

        const layout = measureNativeLayout(panel!, 700, 1);
        try {
            expect(layout.rect(scroller!).height).toBe(400);
            expect(layout.rect(content!).height).toBe(800);
        } finally {
            layout.free();
        }
    });

    it.each([['alone', 1], ['beside other choices', 2]])(
        'keeps what a self-scrolling detail pins in view when shown %s',
        async (_name, optionCount) => {
            const { AgentInputChipPickerPanel } = await import('./AgentInputChipPickerPanel');
            const detail = (
                <View style={{ flexShrink: 1, minHeight: 0 }}>
                    <View testID="detail-list" style={{ flexShrink: 1, minHeight: 0 }}>
                        <View style={{ height: 1200, flexShrink: 0 }} />
                    </View>
                    <View testID="detail-footer" style={{ height: 100, flexShrink: 0 }} />
                </View>
            );
            const screen = await renderScreen(
                <View testID="bounded-popover" style={{ maxHeight: 400 }}>
                    <AgentInputChipPickerPanel
                        title=""
                        showCloseButton={false}
                        maxHeight={400}
                        options={['one', 'two'].slice(0, optionCount).map((id) => ({
                            id,
                            label: id,
                            detailOwnsScroll: true,
                            renderDetailContent: () => detail,
                        }))}
                        selectedOptionId="one"
                        onSelect={() => {}}
                        onRequestClose={() => {}}
                    />
                </View>,
            );

            const layout = measureNativeLayout(screen.findByTestId('bounded-popover')!, 700, 1);
            try {
                const footer = layout.rect(screen.findByTestId('detail-footer')!);
                expect(footer.height).toBe(100);
                expect(footer.top + footer.height).toBeLessThanOrEqual(400);
                expect(layout.rect(screen.findByTestId('detail-list')!).height).toBeGreaterThan(150);
            } finally {
                layout.free();
            }
        },
    );
});
