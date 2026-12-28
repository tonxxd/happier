import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { invokeTestInstanceHandler, renderScreen, standardCleanup } from '@/dev/testkit';

vi.mock('@/text', async () => {
    const { installTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return installTextModuleMock({ translate: (key: string) => key })();
});

vi.mock('react-native-unistyles', async () => {
    const { installUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return installUnistylesMock()();
});

vi.mock('@expo/vector-icons', () => ({
    Ionicons: (props: React.Attributes & Record<string, unknown>) => React.createElement('Ionicons', props),
}));

afterEach(() => {
    standardCleanup();
});

describe('SessionListSearchBar', () => {
    const baseProps = {
        controls: null,
    };

    it('clears the query from the clear control, which only shows with a query', async () => {
        const { SessionListSearchBar } = await import('./SessionListSearchBar');
        const onQueryChange = vi.fn();
        const screen = await renderScreen(<SessionListSearchBar {...baseProps} query="memory" onQueryChange={onQueryChange} />);

        await act(async () => {
            invokeTestInstanceHandler(screen.findByTestId('session-list-search-clear'), 'onPress', { stopPropagation: vi.fn() });
        });
        expect(onQueryChange).toHaveBeenLastCalledWith('');

        await screen.update(<SessionListSearchBar {...baseProps} query="" onQueryChange={onQueryChange} />);
        expect(screen.findByTestId('session-list-search-clear')).toBeNull();
    });

    it('clears the query on Escape', async () => {
        const { SessionListSearchBar } = await import('./SessionListSearchBar');
        const onQueryChange = vi.fn();
        const screen = await renderScreen(<SessionListSearchBar {...baseProps} query="memory" onQueryChange={onQueryChange} />);

        await act(async () => {
            invokeTestInstanceHandler(screen.findByTestId('session-list-search-input'), 'onKeyPress', { nativeEvent: { key: 'Escape' } });
        });
        expect(onQueryChange).toHaveBeenLastCalledWith('');
    });

    it('shows busy content in the clear control slot without changing the slot', async () => {
        const { SessionListSearchBar } = await import('./SessionListSearchBar');
        const screen = await renderScreen(
            <SessionListSearchBar {...baseProps} query="vector" trailingAccessory={<IoniconsTestNode />} onQueryChange={vi.fn()} />,
        );
        const slotStyle = screen.findByTestId('session-list-search-trailing-accessory')?.props.style;
        expect(screen.findByTestId('session-list-search-trailing-accessory-content')).toBeTruthy();
        expect(screen.findByTestId('session-list-search-clear')).toBeNull();

        await screen.update(
            <SessionListSearchBar {...baseProps} query="vector" trailingAccessory={null} onQueryChange={vi.fn()} />,
        );
        expect(screen.findByTestId('session-list-search-trailing-accessory')?.props.style).toEqual(slotStyle);
        expect(screen.findAllByTestId('session-list-search-trailing-accessory-content')).toHaveLength(0);
        expect(screen.findByTestId('session-list-search-clear')).toBeTruthy();
    });
});

function IoniconsTestNode() {
    return React.createElement('View', { testID: 'session-list-search-trailing-accessory-content' });
}
