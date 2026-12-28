import * as React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import type { SessionStorageKind } from '@/sync/domains/session/sessionStorageKind';
import { t } from '@/text';
import { useSetting } from '@/sync/domains/state/storage';
import { Text } from '@/components/ui/text/Text';
import { Icon } from '@/components/ui/icons/Icon';
import { SessionListEmptyViewMenuButton } from './sessionListViewMenu';

const stylesheet = StyleSheet.create((theme) => ({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 8,
    },
    rowSpacer: {
        flex: 1,
    },
    filterChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 28,
        paddingLeft: 12,
        paddingRight: 8,
        borderRadius: 14,
        backgroundColor: theme.colors.surface.inset,
    },
    filterChipPressed: {
        opacity: 0.7,
    },
    filterChipText: {
        fontSize: 13,
        color: theme.colors.text.primary,
    },
    browseActionContainer: {
        marginTop: -4,
    },
    browseActionGroupSurface: {
        backgroundColor: 'transparent',
        boxShadow: 'none',
        shadowOpacity: 0,
        shadowRadius: 0,
        elevation: 0,
    },
}));

export type SessionsListStorageChromeProps = Readonly<{
    directSessionsEnabled: boolean;
    storageKind: SessionStorageKind;
    onSelectStorageKind: (storageKind: SessionStorageKind) => void;
    /** The list is not shown, and its search row normally carries the view options. */
    listHasNoControls?: boolean;
}>;

/**
 * What sits above the session list when it is not plainly the Happier list: the Direct filter with its
 * way back, or the view options while no list is shown to carry them. Otherwise it takes no space.
 */
export const SessionsListStorageChrome = React.memo((props: SessionsListStorageChromeProps) => {
    const router = useRouter();
    const { theme } = useUnistyles();
    const styles = stylesheet;
    useSetting('preferredLanguage');
    if (!props.directSessionsEnabled) return null;

    const showingDirect = props.storageKind === 'direct';
    const viewMenu = props.listHasNoControls ? (
        <SessionListEmptyViewMenuButton
            directSessions={{
                shown: showingDirect,
                onShownChange: (shown) => props.onSelectStorageKind(shown ? 'direct' : 'persisted'),
            }}
        />
    ) : null;

    return (
        <>
            {showingDirect || viewMenu ? (
                <View testID="sessions-list-storage-chrome" style={styles.row}>
                    {showingDirect ? (
                        <Pressable
                            testID="sessions-list-direct-filter"
                            accessibilityRole="button"
                            accessibilityLabel={t('sessionsList.showHappierSessions')}
                            hitSlop={10}
                            onPress={() => props.onSelectStorageKind('persisted')}
                            style={({ pressed }) => [styles.filterChip, pressed ? styles.filterChipPressed : null]}
                        >
                            <Text style={styles.filterChipText}>{t('sessionsList.storageDirectTab')}</Text>
                            <Icon name="x" size={14} color={theme.colors.text.secondary} />
                        </Pressable>
                    ) : null}
                    <View style={styles.rowSpacer} />
                    {viewMenu}
                </View>
            ) : null}
            {showingDirect ? (
                <ItemGroup
                    style={styles.browseActionContainer}
                    containerStyle={styles.browseActionGroupSurface}
                    constrainToContentWidth={false}
                >
                    <Item
                        testID="direct-sessions-browse-button"
                        title={t('directSessions.browseOpenExisting')}
                        subtitle={t('directSessions.browseActionSubtitle')}
                        icon={<Icon name="folder-open" size={20} color={theme.colors.text.secondary} />}
                        onPress={() => {
                            router.push('/direct/browse');
                        }}
                    />
                </ItemGroup>
            ) : null}
        </>
    );
});
