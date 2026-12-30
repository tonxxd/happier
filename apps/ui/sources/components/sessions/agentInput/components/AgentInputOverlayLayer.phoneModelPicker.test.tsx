import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OptionPickerOverlay, type OptionPickerOverlayProps } from '@/components/sessions/pickers/OptionPickerOverlay';
import { motionTokens } from '@/components/ui/motion/motionTokens';
import { renderScreen } from '@/dev/testkit';
import { ModalProvider } from '@/modal';
import type { SessionConfigOptionControl } from '@/sync/domains/sessionControl/configOptionsControl';

import { buildOverlayLayerFixture } from './__tests__/buildOverlayLayerFixture';
import { AgentInputOverlayLayer } from './AgentInputOverlayLayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const env = vi.hoisted(() => ({ width: 390, height: 844, dismissKeyboard: vi.fn() }));

vi.mock('react-native', async () => {
    const { createReactNativeNativeMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeNativeMock({ platformOS: 'android' }, {
        useWindowDimensions: () => ({ width: env.width, height: env.height }),
        Dimensions: { get: () => ({ width: env.width, height: env.height, scale: 1, fontScale: 1 }) },
        Keyboard: { dismiss: env.dismissKeyboard, addListener: () => ({ remove: () => {} }), isVisible: () => false },
        BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    });
});

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

vi.mock('react-native-safe-area-context', async () => {
    const { createSafeAreaContextMock } = await import('@/dev/testkit/mocks/nativeEnvironment');
    return createSafeAreaContextMock({
        keyboard: { isVisible: false, height: 0 },
        safeArea: { top: 24, right: 0, bottom: 24, left: 0 },
    });
});

const DRAWER = 'modal-bottom-sheet';
const LIST = 'model-picker-overlay-list';
const EFFORT = 'model-picker-overlay-selected-option-control-slider:reasoning_effort';

const effortControl = {
    option: {
        id: 'reasoning_effort',
        name: 'Effort',
        type: 'select',
        category: 'thought_level',
        currentValue: 'high',
        options: [{ value: 'low', name: 'low' }, { value: 'high', name: 'high' }],
    },
    effectiveValue: 'high',
    isPending: false,
} satisfies SessionConfigOptionControl;

const models = Array.from({ length: 12 }, (_, index) => ({ value: `m${index}`, label: `Model ${index}` }));

function composer(input: Readonly<{
    open?: boolean;
    picker?: Partial<OptionPickerOverlayProps>;
    onClose?: () => void;
}> = {}) {
    const props = buildOverlayLayerFixture({
        screenWidth: env.width,
        showAgentPicker: input.open ?? true,
        hasAgentPickerOptions: true,
        onAgentPickerRequestClose: input.onClose ?? (() => {}),
        effectiveAgentPickerSelectedOptionId: 'claude',
        agentPickerOptions: [{
            id: 'claude',
            label: 'Claude',
            detailOwnsScroll: true,
            renderDetailContent: () => (
                <OptionPickerOverlay
                    title="Model"
                    options={models}
                    selectedValue="m0"
                    emptyText="empty"
                    canEnterCustomValue={false}
                    selectedOptionControls={[effortControl]}
                    onSelect={() => {}}
                    {...input.picker}
                />
            ),
        }],
    });
    return <ModalProvider><AgentInputOverlayLayer {...props} /></ModalProvider>;
}

/** Opens it the way the button does: the composer is already on screen. */
async function openPicker(input: Parameters<typeof composer>[0] = {}) {
    const screen = await renderScreen(composer({ ...input, open: false }));
    await screen.update(composer({ ...input, open: true }));
    return screen;
}

function finishClosing() {
    act(() => { vi.advanceTimersByTime(motionTokens.overlay.modal.exitMs + 50); });
}

describe('the model picker of the composer on a phone', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        env.width = 390;
        env.height = 844;
        env.dismissKeyboard.mockClear();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('opens as one drawer with every model above the effort, putting the keyboard away', async () => {
        const screen = await openPicker();

        const drawer = screen.findByTestId(DRAWER);
        expect(drawer).toBeTruthy();
        const ids = drawer!.findAll((node) => typeof node.props.testID === 'string').map((node) => node.props.testID as string);
        expect(ids).toContain('model-picker-overlay-search');
        expect(ids).toContain('model-picker-overlay-option:m11');
        expect(ids.indexOf(LIST)).toBeGreaterThan(-1);
        expect(ids.indexOf(EFFORT)).toBeGreaterThan(ids.lastIndexOf('model-picker-overlay-option:m11'));
        expect(screen.findByTestId('agent-input-chip-picker-popover')).toBeNull();
        expect(env.dismissKeyboard).toHaveBeenCalledTimes(1);
        await screen.unmount();
    });

    it('stays open after a model is picked and shows what the composer now has', async () => {
        const onSelect = vi.fn();
        const onClose = vi.fn();
        const screen = await openPicker({ onClose, picker: { onSelect } });

        await screen.pressByTestIdAsync('model-picker-overlay-option:m3');
        expect(onSelect).toHaveBeenCalledExactlyOnceWith('m3');
        await screen.update(composer({ onClose, picker: { onSelect, selectedValue: 'm3' } }));

        expect(screen.findByTestId('model-picker-overlay-option-selected-indicator:m3')).toBeTruthy();
        expect(screen.findByTestId(EFFORT)).toBeTruthy();
        expect(onClose).not.toHaveBeenCalled();
        await screen.unmount();
    });

    it('tells the composer when it is closed', async () => {
        const onClose = vi.fn();
        const screen = await openPicker({ onClose });

        await screen.pressByTestIdAsync('modal-bottom-sheet-close');
        expect(onClose).toHaveBeenCalledTimes(1);
        await screen.update(composer({ onClose, open: false }));
        finishClosing();

        expect(screen.findByTestId(DRAWER)).toBeNull();
        expect(onClose).toHaveBeenCalledTimes(1);

        await screen.update(composer({ onClose, open: true }));
        expect(screen.findByTestId(LIST)).toBeTruthy();
        await screen.unmount();
    });

    it('goes away with the composer', async () => {
        const screen = await openPicker();

        await screen.update(<ModalProvider>{null}</ModalProvider>);
        finishClosing();

        expect(screen.findByTestId(DRAWER)).toBeNull();
        await screen.unmount();
    });

    it('stays a panel at the button on a tablet', async () => {
        env.width = 1024;
        env.height = 1366;
        const screen = await openPicker();

        expect(screen.findByTestId(DRAWER)).toBeNull();
        expect(env.dismissKeyboard).not.toHaveBeenCalled();
        await screen.unmount();
    });
});
