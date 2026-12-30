import React from 'react';
import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { renderScreen } from '@/dev/testkit';
import { View } from 'react-native';
import type { SessionConfigOptionControl } from '@/sync/domains/sessionControl/configOptionsControl';
import { Text } from '@/components/ui/text/Text';


(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockEnv = vi.hoisted(() => ({
    windowWidth: 800,
}));

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        useWindowDimensions: () => ({ width: mockEnv.windowWidth, height: 900 }),
        Dimensions: {
            get: () => ({ width: mockEnv.windowWidth, height: 900, scale: 1, fontScale: 1 }),
        },
    });
});

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({
        translate: (key: string) => key,
    });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

describe('OptionPickerOverlay', () => {
    function flattenStyleFromCallback(
        styleProp: unknown,
        state: { pressed: boolean; hovered?: boolean },
    ): Record<string, unknown> {
        if (typeof styleProp !== 'function') {
            throw new Error('Expected style prop to be a function');
        }
        const resolved = (styleProp as (s: any) => unknown)(state);
        const resolvedArray = Array.isArray(resolved) ? resolved : [resolved];
        return Object.assign({}, ...resolvedArray.filter(Boolean));
    }

    it('is one plain list of names on every screen width, with details only where two names collide', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        for (const windowWidth of [390, 1200]) {
            mockEnv.windowWidth = windowWidth;
            const screen = await renderScreen(<OptionPickerOverlay
                title="Model"
                options={[
                    { value: 'sol', label: 'Sol', description: 'Frontier model' },
                    { value: 'pool:opus', label: 'Opus', description: 'Pool' },
                    { value: 'api:opus', label: 'Opus', description: 'API key' },
                ]}
                selectedValue="sol"
                emptyText="empty"
                canEnterCustomValue={false}
                onSelect={() => {}}
            />);

            expect(screen.findByTestId('model-picker-overlay-column:1')).toBeNull();
            const text = screen.getTextContent();
            expect(text).not.toContain('Frontier model');
            expect(text).toContain('Pool');
            expect(text).toContain('API key');
            await screen.unmount();
        }
    });

    it('selects a named option', async () => {
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={['note']}
                    options={[
                        { value: 'default', label: 'Default', description: 'd' },
                        { value: 'fast', label: 'Fast', description: 'f' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={onSelect}
                />);

        expect(screen.findByTestId('model-picker-overlay-option:fast')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-summary')).toBeTruthy();

        await screen.pressByTestIdAsync('model-picker-overlay-option:fast');

        expect(onSelect).toHaveBeenCalledWith('fast');
    });

    it('hides search input when option count is below threshold', async () => {
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={onSelect}
                />);

        expect(screen.findByTestId('model-picker-overlay-search')).toBeNull();
    });

    it('filters options through the search input and selects the filtered match', async () => {
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const options = [
            { value: 'default', label: 'Default', description: '' },
            ...Array.from({ length: 20 }).map((_, idx) => ({
                value: `model-${idx}`,
                label: idx === 7 ? 'GPT-5.2' : `Model ${idx}`,
                description: '',
            })),
        ];

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={options}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={onSelect}
                />);

        expect(screen.findByTestId('model-picker-overlay-search')).toBeTruthy();
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-search', 'gpt');
        });

        expect(screen.findByTestId('model-picker-overlay-option:model-7')).toBeTruthy();
        await screen.pressByTestIdAsync('model-picker-overlay-option:model-7');

        expect(onSelect).toHaveBeenCalledWith('model-7');
    });

    it('keeps room for the whole list while searching, even when the search began over a keyboard', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const screen = await renderScreen(<OptionPickerOverlay
            title="Model"
            options={Array.from({ length: 20 }).map((_, idx) => ({ value: `model-${idx}`, label: `Model ${idx}` }))}
            selectedValue="model-0"
            emptyText="empty"
            canEnterCustomValue={false}
            onSelect={() => {}}
        />);
        const list = () => screen.findByTestId('model-picker-overlay-list')!;
        await act(async () => {
            list().props.onContentSizeChange?.(300, 880);
            // The keyboard is up by the time the first letter is typed.
            list().props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 210 } } });
        });
        await act(async () => { screen.changeTextByTestId('model-picker-overlay-search', '19'); });
        await act(async () => { list().props.onContentSizeChange?.(300, 44); });
        await act(async () => { screen.changeTextByTestId('model-picker-overlay-search', '18'); });

        expect(Object.assign({}, ...[list().props.style].flat(5).filter(Boolean))).toMatchObject({ height: 880, flexShrink: 1 });
        await screen.unmount();
    });

    it('matches every search word across label and description, and keeps the search field when nothing matches', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const options = Array.from({ length: 12 }).map((_, idx) => ({
            value: `model-${idx}`,
            label: `Model ${idx}`,
            description: idx === 3 ? 'Codex · Open models' : 'Codex · Work',
        }));

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    options={options}
                    selectedValue="model-0"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                />);

        await act(async () => { screen.changeTextByTestId('model-picker-overlay-search', 'open 3'); });
        expect(screen.findByTestId('model-picker-overlay-option:model-3')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-option:model-0')).toBeNull();

        await act(async () => { screen.changeTextByTestId('model-picker-overlay-search', 'nothing'); });
        expect(screen.findByTestId('model-picker-overlay-no-matches')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-search')).toBeTruthy();
    });

    it('renders empty text when there are no options', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[]}
                    selectedValue="default"
                    emptyText="No models available"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                />);

        expect(screen.getTextContent()).toContain('No models available');
    });

    it('renders a loading hint when the probe is loading and only the default option is available', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[{ value: 'default', label: 'Default' }]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    probe={{ phase: 'loading', onRefresh: () => {} }}
                    onSelect={() => {}}
                />);

        expect(screen.getTextContent()).toContain('modelPickerOverlay.loadingModelsA11y');
    });

    it('commits a custom model on blur (no Save button) without pushing a value up-tree on each keystroke', async () => {
        const onSubmitCustomValue = vi.fn();
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={onSelect}
                />);

        expect(screen.findByTestId('model-picker-overlay-custom')).toBeTruthy();
        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        expect(screen.findByTestId('model-picker-overlay-custom-input')).toBeTruthy();

        // Typing must NOT commit up-tree per keystroke. Committing mid-type churns the
        // parent picker option list, which remounts this input and drops the keyboard.
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'c');
        });
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'custom-model');
        });
        expect(onSubmitCustomValue).not.toHaveBeenCalled();

        // There is no explicit Save button; commit happens on blur with the full value.
        expect(screen.findByTestId('model-picker-overlay-custom-save')).toBeNull();
        await act(async () => {
            screen.findByTestId('model-picker-overlay-custom-input')?.props.onBlur?.();
        });

        expect(onSubmitCustomValue).toHaveBeenCalledTimes(1);
        expect(onSubmitCustomValue).toHaveBeenCalledWith('custom-model');
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('does not commit typed custom text when a listed option is selected instead', async () => {
        const onSubmitCustomValue = vi.fn();
        let closeOnSelect = false;
        const host: { unmount: () => Promise<void> } = { unmount: async () => {} };
        const onSelect = vi.fn(() => {
            if (closeOnSelect) void host.unmount();
        });
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={onSelect}
                />);
        host.unmount = screen.unmount;

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'half-typed');
        });

        // A host that closes the picker on select unmounts inside the onSelect call, before the
        // passive effect that refreshes the pending-commit ref can run. The unmount flush must
        // already know the editor was abandoned, or it commits the half-typed id over the choice.
        closeOnSelect = true;
        await screen.pressByTestIdAsync('model-picker-overlay-option:fast');

        expect(onSelect).toHaveBeenCalledWith('fast');
        expect(onSubmitCustomValue).not.toHaveBeenCalled();
    });

    it('discards abandoned custom text when a listed option is selected', async () => {
        const onSubmitCustomValue = vi.fn();
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={onSelect}
                />);

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'half-typed');
        });
        await screen.pressByTestIdAsync('model-picker-overlay-option:fast');

        // Reopening the editor must not revive the abandoned text, or dismissing later would
        // commit it over the selection the user actually made.
        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        expect(screen.findByTestId('model-picker-overlay-custom-input')?.props.value).toBe('');

        await screen.unmount();
        expect(onSubmitCustomValue).not.toHaveBeenCalled();
        expect(onSelect).toHaveBeenCalledWith('fast');
    });

    it('allows re-selecting the same custom model after picking a listed option', async () => {
        const onSubmitCustomValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={() => {}}
                />);

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'my-model');
        });
        await act(async () => {
            screen.findByTestId('model-picker-overlay-custom-input')?.props.onSubmitEditing?.();
        });
        expect(onSubmitCustomValue).toHaveBeenCalledTimes(1);

        // Switching to a listed option abandons that custom selection, so choosing the same custom
        // id again is a real new selection — the commit de-dup must not swallow it.
        await screen.pressByTestIdAsync('model-picker-overlay-option:fast');
        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'my-model');
        });
        await act(async () => {
            screen.findByTestId('model-picker-overlay-custom-input')?.props.onSubmitEditing?.();
        });

        expect(onSubmitCustomValue).toHaveBeenCalledTimes(2);
        expect(onSubmitCustomValue).toHaveBeenLastCalledWith('my-model');
    });

    it('discards abandoned custom text when the selection changes from outside the picker', async () => {
        const onSubmitCustomValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        let setSelected: ((next: string) => void) | null = null;
        function Host() {
            const [selectedValue, setSelectedValue] = React.useState('default');
            setSelected = setSelectedValue;
            return (
                <OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue={selectedValue}
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={() => {}}
                />
            );
        }

        const screen = await renderScreen(<Host />);
        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'half-typed');
        });

        // The selection changes programmatically, not through the picker's own handler.
        await act(async () => {
            setSelected?.('fast');
        });

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        expect(screen.findByTestId('model-picker-overlay-custom-input')?.props.value).toBe('');

        await screen.unmount();
        expect(onSubmitCustomValue).not.toHaveBeenCalled();
    });

    it('discards the draft when an external listed selection replaces an initially custom one', async () => {
        const onSubmitCustomValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        let setSelected: ((next: string) => void) | null = null;
        function Host() {
            const [selectedValue, setSelectedValue] = React.useState('my-model');
            setSelected = setSelectedValue;
            return (
                <OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue={selectedValue}
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={() => {}}
                />
            );
        }

        // Mounts with a custom model already selected, so the editor opens with reason
        // 'selected-custom' — the branch that returns early.
        const screen = await renderScreen(<Host />);
        expect(screen.findByTestId('model-picker-overlay-custom-input')?.props.value).toBe('my-model');

        await act(async () => {
            setSelected?.('fast');
        });
        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        expect(screen.findByTestId('model-picker-overlay-custom-input')?.props.value).toBe('');

        await screen.unmount();
        expect(onSubmitCustomValue).not.toHaveBeenCalled();
    });

    it('does not commit the draft when blur is caused by tapping a listed option', async () => {
        const onSubmitCustomValue = vi.fn();
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                        { value: 'fast', label: 'Fast', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={onSelect}
                />);

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'half-typed');
        });

        // Tapping another control blurs the focused input first. Committing there would publish an
        // unintended intermediate model change before the option the user actually chose.
        await act(async () => {
            screen.findByTestId('model-picker-overlay-option:fast')?.props.onPressIn?.();
            screen.findByTestId('model-picker-overlay-custom-input')?.props.onBlur?.();
        });
        await screen.pressByTestIdAsync('model-picker-overlay-option:fast');

        expect(onSubmitCustomValue).not.toHaveBeenCalled();
        expect(onSelect).toHaveBeenCalledWith('fast');
    });

    it('commits a typed custom model when the picker is dismissed without a blur', async () => {
        const onSubmitCustomValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Default', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue
                    customLabel="Custom model"
                    onSubmitCustomValue={onSubmitCustomValue}
                    onSelect={() => {}}
                />);

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        await act(async () => {
            screen.changeTextByTestId('model-picker-overlay-custom-input', 'custom-model');
        });
        expect(onSubmitCustomValue).not.toHaveBeenCalled();

        // Dismissing the overlay unmounts a still-focused input, which fires no blur on
        // either React Native or React Native Web — the typed id must not be lost.
        await screen.unmount();

        expect(onSubmitCustomValue).toHaveBeenCalledTimes(1);
        expect(onSubmitCustomValue).toHaveBeenCalledWith('custom-model');
    });

    it('matches and submits model identifiers as exact opaque values', async () => {
        const onSelect = vi.fn();
        const onSubmitCustomValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const screen = await renderScreen(
            <OptionPickerOverlay
                title="Models"
                options={[
                    { value: 'model-a', label: 'Plain' },
                    { value: ' model-a ', label: 'Spaced' },
                ]}
                selectedValue=" model-a "
                onSelect={onSelect}
                emptyText="No models"
                canEnterCustomValue
                customLabel="Custom model"
                onSubmitCustomValue={onSubmitCustomValue}
            />,
        );

        expect(screen.findByTestId('model-picker-overlay-custom-input')).toBeNull();
        expect(screen.findByTestId('model-picker-overlay-option-selected-indicator: model-a ')).toBeTruthy();
    });

    it('renders runtime status in the trailing indicator group without replacing a leading provider icon', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const screen = await renderScreen(
            <OptionPickerOverlay
                title="Models"
                summary="Last used: GPT 5.6 Terra"
                notes={['The selected model will be used when this session resumes.']}
                options={[
                    {
                        value: 'gpt-5.6-terra',
                        label: 'GPT 5.6 Terra',
                        icon: <View testID="provider-logo:terra" />,
                        trailingStatusIcon: <React.Fragment />,
                        accessibilityLabel: 'Last used: GPT 5.6 Terra',
                    },
                    { value: 'gpt-5.6-sol', label: 'GPT 5.6 Sol' },
                ]}
                selectedValue="gpt-5.6-sol"
                onSelect={() => {}}
                emptyText="No models"
                canEnterCustomValue={false}
            />,
        );

        const terra = screen.findByTestId('model-picker-overlay-option:gpt-5.6-terra');
        const sol = screen.findByTestId('model-picker-overlay-option:gpt-5.6-sol');
        expect(terra?.props.accessibilityLabel).toBe('Last used: GPT 5.6 Terra');
        expect(terra?.props.accessibilityState).toEqual({ selected: false });
        expect(sol?.props.accessibilityState).toEqual({ selected: true });
        expect(screen.findByTestId('model-picker-overlay-option-selected-indicator:gpt-5.6-terra')).toBeNull();
        expect(screen.findByTestId('model-picker-overlay-option-selected-indicator:gpt-5.6-sol')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-option-icon:gpt-5.6-terra')).toBeTruthy();
        expect(screen.findByTestId('provider-logo:terra')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-option-status-icon:gpt-5.6-terra')).toBeTruthy();
        expect(screen.getTextContent()).toContain('The selected model will be used when this session resumes.');
    });

    it('keeps the runtime-status icon with the checkmark when the selected model is also running', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const screen = await renderScreen(
            <OptionPickerOverlay
                title="Models"
                options={[
                    {
                        value: 'gpt-5.6-sol',
                        label: 'GPT 5.6 Sol',
                        trailingStatusIcon: <React.Fragment />,
                    },
                ]}
                selectedValue="gpt-5.6-sol"
                onSelect={() => {}}
                emptyText="No models"
                canEnterCustomValue={false}
            />,
        );

        const trailingGroup = screen.findByTestId('model-picker-overlay-option-selected-indicator:gpt-5.6-sol');
        expect(trailingGroup).toBeTruthy();
        expect(
            trailingGroup?.findAll((node) => node.props?.testID === 'model-picker-overlay-option-status-icon:gpt-5.6-sol'),
        ).toHaveLength(1);
    });

    it('keeps the custom editor open across parent rerenders while the selected listed value has not changed yet', async () => {
        const onSubmitCustomValue = vi.fn();
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const renderOverlay = () => (
            <OptionPickerOverlay
                title="Model"
                notes={[]}
                options={[
                    { value: 'default', label: 'Default', description: '' },
                ]}
                selectedValue="default"
                emptyText="empty"
                canEnterCustomValue
                customLabel="Custom model"
                onSubmitCustomValue={onSubmitCustomValue}
                onSelect={onSelect}
            />
        );

        const screen = await renderScreen(renderOverlay());

        await screen.pressByTestIdAsync('model-picker-overlay-custom');
        expect(screen.findByTestId('model-picker-overlay-custom-input')).toBeTruthy();

        await act(async () => {
            screen.tree.update(renderOverlay());
        });

        expect(screen.findByTestId('model-picker-overlay-custom-input')).toBeTruthy();
    });

    it('shows the selected listed option after async options hydrate a previously custom-looking value', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const renderOverlay = (options: Array<{ value: string; label: string; description?: string }>) => (
            <OptionPickerOverlay
                title="Model"
                notes={[]}
                options={options}
                selectedValue="openai-codex/gpt-5.5"
                emptyText="empty"
                canEnterCustomValue
                customLabel="Custom model"
                onSelect={() => {}}
            />
        );

        const screen = await renderScreen(renderOverlay([
            { value: 'default', label: 'Default', description: '' },
        ]));

        expect(screen.findByTestId('model-picker-overlay-custom-input')).toBeTruthy();

        await act(async () => {
            screen.tree.update(renderOverlay([
                { value: 'default', label: 'Default', description: '' },
                { value: 'openai-codex/gpt-5.5', label: 'gpt-5.5', description: 'OpenAI' },
            ]));
        });

        expect(Boolean(screen.findByTestId('model-picker-overlay-custom-input'))).toBe(false);
        expect(Boolean(screen.findByTestId('model-picker-overlay-option-selected-indicator:openai-codex/gpt-5.5'))).toBe(true);
    });

    it('shows a loading indicator when models are being probed', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[{ value: 'default', label: 'Default', description: '' }]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                    probe={{ phase: 'loading' }}
                />);

        expect(screen.findByProps({ accessibilityLabel: 'modelPickerOverlay.loadingModelsA11y' })).toBeTruthy();
    });

    it('calls refresh handler from the picker when provided', async () => {
        const onRefresh = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[{ value: 'default', label: 'Default', description: '' }]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                    probe={{ phase: 'idle', onRefresh }}
                />);

        expect(screen.findByTestId('model-picker-overlay-refresh')).toBeTruthy();
        expect(screen.findByProps({ accessibilityLabel: 'modelPickerOverlay.refreshModelsA11y' })).toBeTruthy();
        await screen.pressByTestIdAsync('model-picker-overlay-refresh');

        expect(onRefresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the refresh button beside the header accessory so overflow-clipped surfaces do not cut it off', async () => {
        const onRefresh = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Model"
                    notes={[]}
                    options={[
                        { value: 'default', label: 'Use CLI settings', description: '' },
                    ]}
                    selectedValue="default"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                    headerAccessory={<View testID="model-picker-overlay-header-accessory" />}
                    probe={{ phase: 'idle', onRefresh }}
                />);

        const refresh = screen.findByTestId('model-picker-overlay-refresh');
        const headerAccessory = screen.findByTestId('model-picker-overlay-header-accessory');
        expect(refresh).toBeTruthy();
        expect(headerAccessory).toBeTruthy();
        expect(typeof refresh?.props.style).toBe('function');

        const resolved = refresh?.props.style({ pressed: false }) as unknown;
        const resolvedArray = Array.isArray(resolved) ? resolved : [resolved];
        const base = resolvedArray[0] as any;
        // If the refresh control is positioned outside the header row (e.g. negative right offsets),
        // it can be clipped by overflow-hidden popover surfaces (like agent-input pickers).
        expect(base?.right).toBeUndefined();
        expect(base?.position).not.toBe('absolute');

        // The refresh button and header accessory should stay together in the same
        // trailing title-row action group so the accessory does not float between
        // the title text and the refresh affordance.
        expect(headerAccessory?.parent?.parent).toBe(refresh?.parent);
    });

    const effortControl = {
        option: {
            id: 'reasoning_effort',
            name: 'Thinking',
            type: 'select',
            currentValue: 'medium',
            options: [
                { value: 'low', name: 'Low' },
                { value: 'medium', name: 'Medium' },
                { value: 'high', name: 'High' },
            ],
        },
        effectiveValue: 'medium',
        isPending: false,
    } as const;

    async function renderWithControls(selectedOptionControls: ReadonlyArray<SessionConfigOptionControl>) {
        const onSelect = vi.fn();
        const onSelectOptionControlValue = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
        const screen = await renderScreen(<OptionPickerOverlay
            title="Model"
            options={[{ value: 'sol', label: 'Sol' }, { value: 'luna', label: 'Luna' }]}
            selectedValue="sol"
            emptyText="empty"
            canEnterCustomValue={false}
            selectedOptionControls={selectedOptionControls}
            onSelectOptionControlValue={onSelectOptionControlValue}
            onSelect={onSelect}
        />);
        return { screen, onSelect, onSelectOptionControlValue };
    }

    it('sets the effort of the chosen model on a slider that stays outside the scrolling list', async () => {
        const { screen, onSelect, onSelectOptionControlValue } = await renderWithControls([effortControl]);

        expect(screen.findByTestId('model-picker-overlay-list')
            ?.findAll((node) => node.props?.testID === 'model-picker-overlay-selected-controls')).toHaveLength(0);
        expect(screen.findByTestId('model-picker-overlay-selection-title')?.props.accessibilityLabel).toBe('Sol, Medium');

        await act(async () => {
            screen.findByTestId('model-picker-overlay-selected-option-control-slider:reasoning_effort')
                ?.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
        });
        expect(onSelectOptionControlValue).toHaveBeenCalledWith('reasoning_effort', 'high');
        expect(onSelect).not.toHaveBeenCalled();
    });

    it.each([
        ['a two-step speed choice', { id: 'service_tier', type: 'select', off: 'standard', on: 'fast' }],
        ['a boolean speed option', { id: 'speed', type: 'boolean', off: 'standard', on: 'fast' }],
        ['a boolean fast option', { id: 'fast', type: 'boolean', off: 'false', on: 'true' }],
    ])('turns Fast on and off with one bolt for %s', async (_name, { id, type, off, on }) => {
        for (const [effectiveValue, nextValue] of [[off, on], [on, off]]) {
            const { screen, onSelectOptionControlValue } = await renderWithControls([{
                option: {
                    id,
                    name: 'Speed',
                    type,
                    currentValue: off,
                    options: [{ value: off, name: 'Standard' }, { value: on, name: 'Fast' }],
                },
                effectiveValue,
                isPending: false,
            }]);
            const bolt = screen.findByTestId(`model-picker-overlay-selected-option-control-fast:${id}`);
            expect(bolt?.props.accessibilityLabel).toBe('Fast');
            expect(bolt?.props.accessibilityState).toMatchObject({ checked: effectiveValue === on });
            await screen.pressByTestIdAsync(`model-picker-overlay-selected-option-control-fast:${id}`);
            expect(onSelectOptionControlValue).toHaveBeenCalledWith(id, nextValue);
            await screen.unmount();
        }
    });

    it('shows no bolt for a model without Fast, and keeps other choices as they were', async () => {
        const { screen, onSelectOptionControlValue } = await renderWithControls([
            { ...effortControl, disabled: true, disabledByOptionName: 'Ultracode' },
            {
                option: { id: 'ultracode', name: 'Ultracode', type: 'boolean', currentValue: 'false' },
                effectiveValue: 'true',
                isPending: false,
            },
            {
                option: {
                    id: 'verbosity',
                    name: 'Verbosity',
                    type: 'select',
                    currentValue: 'short',
                    options: [{ value: 'short', name: 'Short' }, { value: 'long', name: 'Long' }],
                },
                effectiveValue: 'short',
                isPending: false,
            },
        ]);

        expect(screen.findAll((node) => String(node.props?.testID).includes('control-fast:'))).toHaveLength(0);
        expect(screen.findByTestId('model-picker-overlay-selected-option-control-overridden:reasoning_effort')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-selected-option-control-switch:ultracode')).toBeTruthy();
        await screen.pressByTestIdAsync('model-picker-overlay-selected-option-control-option:verbosity:long');
        expect(onSelectOptionControlValue).toHaveBeenCalledWith('verbosity', 'long');
    });

    it('renders option icons beside the model title', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Favorites"
                    notes={[]}
                    options={[
                        {
                            value: 'claude-fable-5',
                            label: 'Fable 5',
                            description: 'Claude',
                            icon: React.createElement('ProviderLogo', { testID: 'provider-logo:claude' }),
                        },
                    ]}
                    selectedValue="claude-fable-5"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                />);

        const option = screen.findByTestId('model-picker-overlay-option:claude-fable-5');
        expect(option).toBeTruthy();
        expect(option?.findAll((node) => node.props?.testID === 'model-picker-overlay-option-icon:claude-fable-5')).toHaveLength(1);
        expect(option?.findAll((node) => node.props?.testID === 'provider-logo:claude')).toHaveLength(1);
        expect(screen.findByTestId(
            'model-picker-overlay-option-selected-indicator:claude-fable-5',
        )).toBeTruthy();
        expect(option?.findAll((node) => (
            String(node.type) === 'Text' && node.props?.children === 'Fable 5'
        ))).toHaveLength(1);
    });

    it('renders the favorite toggle only inside the selected option card and routes favorite changes separately from selection', async () => {
        const onSelect = vi.fn();
        const onToggleFavorite = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
            title="Model"
            notes={[]}
            options={[
                { value: 'gpt-5.4', label: 'GPT 5.4', description: 'Frontier model.' },
                { value: 'gpt-5.4-mini', label: 'GPT 5.4 Mini', description: 'Smaller model.' },
            ]}
            selectedValue="gpt-5.4"
            emptyText="empty"
            canEnterCustomValue={false}
            favoriteOptions={{
                values: new Set(['gpt-5.4']),
                onToggle: onToggleFavorite,
            }}
            onSelect={onSelect}
        />);

        expect(screen.findByTestId('model-picker-overlay-option-favorite:gpt-5.4')).toBeTruthy();
        expect(screen.findByTestId('model-picker-overlay-option-favorite:gpt-5.4-mini')).toBeNull();

        await screen.pressByTestIdAsync('model-picker-overlay-option-favorite:gpt-5.4');

        expect(onToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({
            value: 'gpt-5.4',
            label: 'GPT 5.4',
        }));
        expect(onSelect).not.toHaveBeenCalled();
    });

    it('uses caller-provided search and refresh copy when supplied', async () => {
        const onRefresh = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Branches"
                    notes={[]}
                    options={Array.from({ length: 12 }).map((_, index) => ({
                        value: `branch-${index}`,
                        label: `Branch ${index}`,
                        description: '',
                    }))}
                    selectedValue="branch-0"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                    searchPlaceholder="Search branches…"
                    probe={{
                        phase: 'idle',
                        onRefresh,
                        refreshAccessibilityLabel: 'Refresh branches',
                    }}
                />);

        expect(screen.findByProps({ testID: 'model-picker-overlay-search' }).props.placeholder).toBe('Search branches…');

        expect(screen.findByProps({ testID: 'model-picker-overlay-refresh' }).props.accessibilityLabel).toBe('Refresh branches');
    });

    it('renders caller-provided summary content, header accessory, and option test id prefix', async () => {
        const onSelect = vi.fn();
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
                    title="Mode"
                    notes={[]}
                    options={[
                        { value: 'build', label: 'Build', description: 'Default behavior.' },
                        { value: 'review', label: 'Review', description: 'Review and critique mode.' },
                    ]}
                    selectedValue="build"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={onSelect}
                    summary={<Text testID="agent-input-session-mode-summary">Build mode summary</Text>}
                    headerAccessory={<View testID="agent-input-session-mode-refresh" />}
                    optionTestIDPrefix="agent-input-session-mode-option"
                />);

        expect(screen.findByTestId('agent-input-session-mode-summary')).toBeTruthy();
        expect(screen.findByTestId('agent-input-session-mode-refresh')).toBeTruthy();
        expect(screen.findByTestId('agent-input-session-mode-option:review')).toBeTruthy();

        await screen.pressByTestIdAsync('agent-input-session-mode-option:review');

        expect(onSelect).toHaveBeenCalledWith('review');
    });

    it('applies hover background styling to option cards on web', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
            title="Mode"
            notes={[]}
            options={[
                { value: 'build', label: 'Build', description: 'Default behavior.' },
                { value: 'review', label: 'Review', description: 'Review and critique mode.' },
            ]}
            selectedValue="build"
            emptyText="empty"
            canEnterCustomValue={false}
            onSelect={() => {}}
        />);

        const card = screen.findByTestId('model-picker-overlay-option:review');
        if (!card) {
            throw new Error('Expected option card to render');
        }
        const base = flattenStyleFromCallback(card.props.style, { pressed: false, hovered: false });
        const hovered = flattenStyleFromCallback(card.props.style, { pressed: false, hovered: true });
        expect(hovered.backgroundColor).not.toBe(base.backgroundColor);
    });

    it('applies hover background styling to the custom option card on web', async () => {
        const { OptionPickerOverlay } = await import('./OptionPickerOverlay');

        const screen = await renderScreen(<OptionPickerOverlay
            title="Model"
            notes={[]}
            options={[{ value: 'default', label: 'Default', description: '' }]}
            selectedValue="default"
            emptyText="empty"
            canEnterCustomValue
            onSelect={() => {}}
        />);

        const customCard = screen.findByTestId('model-picker-overlay-custom');
        if (!customCard) {
            throw new Error('Expected custom option card to render');
        }
        const base = flattenStyleFromCallback(customCard.props.style, { pressed: false, hovered: false });
        const hovered = flattenStyleFromCallback(customCard.props.style, { pressed: false, hovered: true });
        expect(hovered.backgroundColor).not.toBe(base.backgroundColor);
    });

    describe('search focus', () => {
        const manyOptions = Array.from({ length: 6 }, (_, index) => ({ value: `m${index}`, label: `Model ${index}` }));

        async function renderPicker(options: ReadonlyArray<{ value: string; label: string }>, focus: () => void) {
            const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
            const build = (next: typeof options) => (
                <OptionPickerOverlay
                    title="Model"
                    options={next}
                    selectedValue=""
                    emptyText="empty"
                    canEnterCustomValue={false}
                    onSelect={() => {}}
                />
            );
            const screen = await renderScreen(build(options), {
                createNodeMock: (element) => (
                    (element.props as { testID?: string }).testID === 'model-picker-overlay-search' ? { focus } : null
                ),
            });
            return { update: (next: typeof options) => screen.update(build(next)) };
        }

        it('puts the cursor in the search field when the picker opens', async () => {
            const focus = vi.fn();
            await renderPicker(manyOptions, focus);
            expect(focus).toHaveBeenCalledTimes(1);
        });

        it('waits for a list that is still loading, and takes the focus only once', async () => {
            const focus = vi.fn();
            const picker = await renderPicker([], focus);
            expect(focus).not.toHaveBeenCalled();
            await picker.update(manyOptions);
            expect(focus).toHaveBeenCalledTimes(1);
            await picker.update(manyOptions.slice(0, 2));
            await picker.update(manyOptions);
            expect(focus).toHaveBeenCalledTimes(1);
        });

        it('leaves the keyboard closed on a phone', async () => {
            const { Platform } = await import('react-native');
            const os = Platform.OS;
            Platform.OS = 'android';
            try {
                const focus = vi.fn();
                await renderPicker(manyOptions, focus);
                expect(focus).not.toHaveBeenCalled();
            } finally {
                Platform.OS = os;
            }
        });
    });

    describe('closing the panel it is shown in', () => {
        const effort: SessionConfigOptionControl = {
            option: {
                id: 'effort',
                name: 'Effort',
                type: 'select',
                currentValue: 'low',
                options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }],
            },
            effectiveValue: 'low',
            isPending: false,
        };

        async function renderInPanel() {
            const { OptionPickerOverlay } = await import('./OptionPickerOverlay');
            const { AgentInputChipPickerDetailPane } = await import('@/components/sessions/agentInput/components/AgentInputChipPickerDetailPane');
            const calls: string[] = [];
            const screen = await renderScreen(<AgentInputChipPickerDetailPane
                option={{
                    id: 'models',
                    label: 'Models',
                    renderDetailContent: () => (
                        <OptionPickerOverlay
                            title="Model"
                            options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]}
                            selectedValue="a"
                            emptyText="empty"
                            canEnterCustomValue
                            onSelect={(value) => calls.push(`select:${value}`)}
                            selectedOptionControls={[effort]}
                            onSelectOptionControlValue={(id, value) => calls.push(`${id}:${value}`)}
                            favoriteOptions={{ values: new Set(), onToggle: (option) => calls.push(`favorite:${option.value}`) }}
                        />
                    ),
                }}
                onApply={() => {}}
                applyLabel="Use"
                onSelectDetailOption={() => {}}
                onRequestClose={() => calls.push('close')}
            />);
            const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
            return { screen, calls, settle };
        }

        it('closes after a model is chosen', async () => {
            const { screen, calls, settle } = await renderInPanel();
            await screen.pressByTestIdAsync('model-picker-overlay-option:b');
            await settle();
            expect(calls).toEqual(['select:b', 'close']);
        });

        it('closes after a typed model is submitted, but not when the field only loses focus', async () => {
            const { screen, calls, settle } = await renderInPanel();
            await screen.pressByTestIdAsync('model-picker-overlay-custom');
            const type = async (value: string) => {
                await act(async () => { screen.findByTestId('model-picker-overlay-custom-input')!.props.onChangeText(value); });
            };
            await type('mine');
            await act(async () => { screen.findByTestId('model-picker-overlay-custom-input')!.props.onBlur(); });
            await settle();
            expect(calls).toEqual(['select:mine']);
            await type('other');
            await act(async () => { screen.findByTestId('model-picker-overlay-custom-input')!.props.onSubmitEditing(); });
            await settle();
            expect(calls).toEqual(['select:mine', 'select:other', 'close']);
        });

        it("stays open while the chosen model's settings change", async () => {
            const { SelectedOptionPanel } = await import('./SelectedOptionPanel');
            const { screen, calls, settle } = await renderInPanel();
            await act(async () => { screen.tree.root.findByType(SelectedOptionPanel).props.onSelectValue('effort', 'high'); });
            await settle();
            expect(calls).toEqual(['effort:high']);
        });
    });
});
