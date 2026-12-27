import * as React from 'react';
import { Platform } from 'react-native';

import type { ActionListItem } from '@/components/ui/lists/ActionListSection';
import { Icon, type IconName } from '@/components/ui/icons/Icon';
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import { t } from '@/text';
import { runAfterInteractionsWithFallback } from '@/utils/timing/runAfterInteractionsWithFallback';
import { AGENT_INPUT_MENU_ICON_SIZE_PX } from '../definitions/agentInputChipIconMetrics';

const NATIVE_PICKER_OPEN_AFTER_POPOVER_DISMISS_DELAY_MS = 250;

function runAfterNativePopoverDismiss(action: () => void): void {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
        action();
        return;
    }
    // On RN 0.81 New Arch this is a microtask, not a real deferral (see the helper's doc comment):
    // InteractionManager is the no-op stub, so nothing can starve it and nothing waits for the
    // popover's exit animation. The bounded `setTimeout` below is what actually lets the popover
    // dismiss before the OS picker takes over the screen.
    runAfterInteractionsWithFallback(() => {
        setTimeout(action, NATIVE_PICKER_OPEN_AFTER_POPOVER_DISMISS_DELAY_MS);
    });
}

export type NativeAttachSources = Readonly<{
    onPickFile: () => void;
    onPickImage: () => void;
    onPasteImage?: () => void;
    onTakePhoto?: () => void;
}>;

/** The ways to attach something on a phone, for both the chip's chooser and the composer menu. */
export function buildNativeAttachActions(
    sources: NativeAttachSources,
    close: () => void,
    iconTint?: string,
): ActionListItem[] {
    const buildAction = (id: string, label: string, icon: IconName, open: () => void): ActionListItem => ({
        id,
        testID: `attachments-action-${id}`,
        label,
        ...(iconTint ? {
            icon: normalizeNodeForView(<Icon name={icon} size={AGENT_INPUT_MENU_ICON_SIZE_PX} color={iconTint} />),
        } : {}),
        onPress: () => {
            close();
            runAfterNativePopoverDismiss(open);
        },
    });
    return [
        ...(sources.onPasteImage ? [buildAction('paste-image', t('common.pasteImage'), 'clipboard', sources.onPasteImage)] : []),
        ...(sources.onTakePhoto ? [buildAction('take-photo', t('common.takePhoto'), 'camera', sources.onTakePhoto)] : []),
        buildAction('add-image', t('common.addImage'), 'image', sources.onPickImage),
        buildAction('add-file', t('common.addFile'), 'paperclip', sources.onPickFile),
    ];
}
