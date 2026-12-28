import React from 'react';
import { Pressable } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';

import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { t } from '@/text';
import { useSettingMutable } from '@/sync/domains/state/storage';
import type { SessionFolderViewModeV1 } from './sessionFolderShellTypes';
import type { SessionListFolderSortModeV1 } from '@/sync/domains/session/listing/sessionListFolderSortMode';
import { Icon, ICON_SIZE } from '@/components/ui/icons/Icon';
import {
    SESSION_LIST_ORDERING_MODES_V1,
    resolveEffectiveSessionListFolderSortMode,
    type SessionListOrderingModeV1,
} from '@/sync/domains/session/listing/sessionListOrderingRules';

const VIEW_MENU_BUTTON_STYLE = { width: 32, height: 34, alignItems: 'center', justifyContent: 'center' } as const;
const FOLDER_SORT_MODE_ACTION_PREFIX = 'session-folder-sort-mode:';

function resolveFolderSortModeAction(itemId: string): SessionListFolderSortModeV1 | null {
    if (!itemId.startsWith(FOLDER_SORT_MODE_ACTION_PREFIX)) return null;
    const rawMode = itemId.slice(FOLDER_SORT_MODE_ACTION_PREFIX.length);
    return rawMode === 'mixed' || rawMode === 'foldersFirst' ? rawMode : null;
}

function resolveOrderingModeAction(itemId: string): SessionListOrderingModeV1 | null {
    return itemId === 'custom' || itemId === 'created' || itemId === 'updated' ? itemId : null;
}

function getOrderingModeTitle(mode: SessionListOrderingModeV1): string {
    if (mode === 'created') return t('sessionsList.orderingMode.created');
    if (mode === 'updated') return t('sessionsList.orderingMode.updated');
    return t('sessionsList.orderingMode.custom');
}

const DIRECT_SESSIONS_ACTION = 'toggle-direct-sessions';

/** Present only when Direct sessions are available; the list shows Happier sessions otherwise. */
export type SessionListDirectSessionsView = Readonly<{
    shown: boolean;
    onShownChange: (shown: boolean) => void;
}>;

function buildDirectSessionsItem(shown: boolean, colors: Readonly<{ icon: string; selected: string }>): DropdownMenuItem {
    return {
        id: DIRECT_SESSIONS_ACTION,
        testID: 'session-list-show-direct-sessions',
        category: t('sessionsList.filters'),
        title: t('sessionsList.showDirectSessions'),
        icon: <Icon name="terminal" size={ICON_SIZE.sm} color={colors.icon} />,
        rightElement: shown ? <Icon name="check" size={ICON_SIZE.sm} color={colors.selected} /> : null,
    };
}

function buildInactiveSessionsItem(hidden: boolean, iconColor: string): DropdownMenuItem {
    return {
        id: hidden ? 'show-inactive' : 'hide-inactive',
        category: t('sessionsList.filters'),
        title: hidden ? t('sessionsList.showInactiveSessions') : t('sessionsList.hideInactiveSessions'),
        icon: <Icon name="funnel-simple" size={ICON_SIZE.sm} color={iconColor} />,
    };
}

function SessionListViewMenuDropdown(props: Readonly<{
    items: DropdownMenuItem[];
    onSelect: (itemId: string) => void;
    selectedId: string | null;
    iconColor: string;
}>) {
    const [open, setOpen] = React.useState(false);
    return (
        <DropdownMenu
            open={open}
            onOpenChange={setOpen}
            items={props.items}
            onSelect={props.onSelect}
            selectedId={props.selectedId}
            placement="left"
            variant="slim"
            matchTriggerWidth={false}
            maxWidthCap={260}
            showCategoryTitles={true}
            popoverPortalWebTarget="body"
            trigger={({ toggle }) => (
                <Pressable
                    testID="session-list-ordering-menu-trigger"
                    accessibilityRole="button"
                    accessibilityLabel={t('sessionsList.viewOptions')}
                    onPress={(event) => {
                        event?.stopPropagation?.();
                        toggle();
                    }}
                    hitSlop={{ top: 5, bottom: 5 }}
                    style={VIEW_MENU_BUTTON_STYLE}
                >
                    <Icon name="funnel-simple" size={ICON_SIZE.md} color={props.iconColor} />
                </Pressable>
            )}
        />
    );
}

/** View options for a list with no section header to carry them: only the choices that can fill it. */
export function SessionListEmptyViewMenuButton(props: Readonly<{ directSessions: SessionListDirectSessionsView }>) {
    const { theme } = useUnistyles();
    const [hideInactiveSessions, setHideInactiveSessions] = useSettingMutable('hideInactiveSessions');
    const iconColor = theme.colors.text.secondary;
    return (
        <SessionListViewMenuDropdown
            items={[
                buildInactiveSessionsItem(hideInactiveSessions, iconColor),
                buildDirectSessionsItem(props.directSessions.shown, { icon: iconColor, selected: theme.colors.accent.blue }),
            ]}
            onSelect={(itemId) => {
                if (itemId === DIRECT_SESSIONS_ACTION) props.directSessions.onShownChange(!props.directSessions.shown);
                else setHideInactiveSessions(itemId === 'hide-inactive');
            }}
            selectedId={null}
            iconColor={iconColor}
        />
    );
}

export function SessionListViewMenuButton(props: Readonly<{
    folderViewMode: SessionFolderViewModeV1;
    onFolderViewModeChange: (mode: SessionFolderViewModeV1) => void;
    orderingMode: SessionListOrderingModeV1;
    onOrderingModeChange: (mode: SessionListOrderingModeV1) => void;
    folderSortMode: SessionListFolderSortModeV1;
    onFolderSortModeChange: (mode: SessionListFolderSortModeV1) => void;
    hideInactiveSessions: boolean;
    onHideInactiveSessionsChange: (next: boolean) => void;
    directSessions?: SessionListDirectSessionsView;
    disabled?: boolean;
}>) {
    const { theme } = useUnistyles();
    const iconColor = props.disabled ? theme.colors.text.tertiary : theme.colors.text.secondary;
    const selectedIconColor = theme.colors.accent.blue;
    const effectiveFolderSortMode = resolveEffectiveSessionListFolderSortMode({
        orderingMode: props.orderingMode,
        folderSortMode: props.folderSortMode,
    });
    const folderSortLockedByOrdering = props.orderingMode !== 'custom';

    const items = React.useMemo((): DropdownMenuItem[] => [
        ...SESSION_LIST_ORDERING_MODES_V1.map((mode): DropdownMenuItem => ({
            id: mode,
            testID: `session-list-ordering-mode-${mode}`,
            category: t('sessionsList.orderingMode.title'),
            title: getOrderingModeTitle(mode),
            icon: (
                <Icon
                    name={mode === 'custom' ? 'list' : mode === 'created' ? 'calendar' : 'clock'}
                    size={ICON_SIZE.sm}
                    color={iconColor}
                />
            ),
            rightElement: props.orderingMode === mode
                ? <Icon name="check" size={ICON_SIZE.sm} color={selectedIconColor} />
                : null,
        })),
        {
            id: props.folderViewMode === 'tree' ? 'folder-view-off' : 'folder-view-tree',
            testID: 'session-folder-view-toggle',
            category: t('sessionsList.folderVisibility'),
            title: props.folderViewMode === 'tree'
                ? t('sessionsList.folderViewOff')
                : t('sessionsList.folderViewTree'),
            icon: <Icon name="folder" size={ICON_SIZE.sm} color={iconColor} />,
            disabled: props.disabled,
        },
        {
            id: `${FOLDER_SORT_MODE_ACTION_PREFIX}foldersFirst`,
            testID: 'session-folder-sort-mode-folders-first',
            category: t('sessionsList.folderSortMode'),
            title: t('sessionsList.folderSortFoldersFirst'),
            subtitle: t('sessionsList.folderSortFoldersFirstDescription'),
            icon: <Icon name="folder" size={ICON_SIZE.sm} color={iconColor} />,
            disabled: props.disabled,
            rightElement: effectiveFolderSortMode === 'foldersFirst'
                ? <Icon name="check" size={ICON_SIZE.sm} color={selectedIconColor} />
                : null,
        },
        {
            id: `${FOLDER_SORT_MODE_ACTION_PREFIX}mixed`,
            testID: 'session-folder-sort-mode-mixed',
            category: t('sessionsList.folderSortMode'),
            title: t('sessionsList.folderSortMixed'),
            subtitle: folderSortLockedByOrdering
                ? t('sessionsList.folderSortMixedDisabledInDateMode')
                : t('sessionsList.folderSortMixedDescription'),
            icon: <Icon name="arrows-down-up" size={ICON_SIZE.sm} color={iconColor} />,
            disabled: props.disabled || folderSortLockedByOrdering,
            rightElement: effectiveFolderSortMode === 'mixed'
                ? <Icon name="check" size={ICON_SIZE.sm} color={selectedIconColor} />
                : null,
        },
        buildInactiveSessionsItem(props.hideInactiveSessions, iconColor),
        ...(props.directSessions
            ? [buildDirectSessionsItem(props.directSessions.shown, { icon: iconColor, selected: selectedIconColor })]
            : []),
    ], [
        effectiveFolderSortMode,
        folderSortLockedByOrdering,
        iconColor,
        props.directSessions,
        props.disabled,
        props.folderViewMode,
        props.hideInactiveSessions,
        props.orderingMode,
        selectedIconColor,
    ]);

    const handleSelect = React.useCallback((itemId: string) => {
        const orderingMode = resolveOrderingModeAction(itemId);
        if (orderingMode) {
            props.onOrderingModeChange(orderingMode);
            return;
        }
        const folderSortMode = resolveFolderSortModeAction(itemId);
        if (folderSortMode) {
            if (props.orderingMode !== 'custom') return;
            props.onFolderSortModeChange(folderSortMode);
            return;
        }
        if (itemId === 'folder-view-tree') {
            props.onFolderViewModeChange('tree');
            return;
        }
        if (itemId === 'folder-view-off') {
            props.onFolderViewModeChange('off');
            return;
        }
        if (itemId === 'hide-inactive') {
            props.onHideInactiveSessionsChange(true);
            return;
        }
        if (itemId === 'show-inactive') {
            props.onHideInactiveSessionsChange(false);
            return;
        }
        if (itemId === DIRECT_SESSIONS_ACTION) {
            props.directSessions?.onShownChange(!props.directSessions.shown);
        }
    }, [props]);

    return (
        <SessionListViewMenuDropdown
            items={items}
            onSelect={handleSelect}
            selectedId={props.folderViewMode === 'tree' ? 'folder-view-tree' : 'folder-view-off'}
            iconColor={iconColor}
        />
    );
}
