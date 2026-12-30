import * as React from 'react';
import { Keyboard, ScrollView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';

import { Modal, type CustomModalInjectedProps } from '@/modal';

import { AgentInputChipPickerPanel, type AgentInputChipPickerPanelProps } from './AgentInputChipPickerPanel';
import { agentInputChipPickerDetailsOwnScroll } from './AgentInputChipPickerTypes';

export type AgentInputChipPickerDrawerProps = Omit<AgentInputChipPickerPanelProps, 'showCloseButton' | 'maxHeight'>;

type PickerSource = Readonly<{
    get: () => AgentInputChipPickerDrawerProps;
    set: (next: AgentInputChipPickerDrawerProps) => void;
    subscribe: (listener: () => void) => () => void;
}>;

/**
 * Carries the composer's picker to the drawer, which is mounted elsewhere in the tree. Updating the
 * modal itself would re-render every reader of the modal state, the composer among them.
 */
function createPickerSource(initial: AgentInputChipPickerDrawerProps): PickerSource {
    let current = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => current,
        set: (next) => {
            current = next;
            listeners.forEach((listener) => listener());
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
    };
}

function DrawerContent(props: CustomModalInjectedProps & Readonly<{ source: PickerSource }>) {
    const picker = React.useSyncExternalStore(props.source.subscribe, props.source.get, props.source.get);
    const panel = <AgentInputChipPickerPanel {...picker} title="" showCloseButton={false} />;
    // As in the popover, exactly one scroller owns the content.
    if (agentInputChipPickerDetailsOwnScroll(picker.options)) return panel;
    return <ScrollView keyboardShouldPersistTaps="handled" style={styles.scroller}>{panel}</ScrollView>;
}

/**
 * The composer's picker as a bottom drawer, for phones, where a panel hanging above the button has too
 * little room over an open keyboard. It is open for as long as it is mounted.
 */
export function AgentInputChipPickerDrawer(props: AgentInputChipPickerDrawerProps) {
    const [source] = React.useState(() => createPickerSource(props));
    React.useEffect(() => { source.set(props); }, [props, source]);

    React.useEffect(() => {
        Keyboard.dismiss();
        let dismissed = false;
        const id = Modal.show({
            component: DrawerContent,
            props: { source },
            chrome: { kind: 'sheet', title: source.get().title },
            onRequestClose: () => {
                dismissed = true;
                source.get().onRequestClose();
            },
        });
        return () => {
            if (!dismissed) Modal.hide(id);
        };
    }, [source]);

    return null;
}

const styles = StyleSheet.create(() => ({
    scroller: {
        flexGrow: 0,
        flexShrink: 1,
    },
}));
