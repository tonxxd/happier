import * as React from 'react';
import { Pressable, View, type TextStyle } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { resolveItemGroupContentHorizontalInsetPx } from '@/components/ui/lists/itemGroupSpacing';
import { TextInput } from '@/components/ui/text/Text';
import { t } from '@/text';

const SEARCH_FIELD_HEIGHT_PX = 34;
const SEARCH_INPUT_CHROME_RESET_STYLE = {
    outline: 'none',
    outlineStyle: 'none',
    outlineWidth: 0,
    outlineColor: 'transparent',
    outlineOffset: 0,
    boxShadow: 'none',
    borderWidth: 0,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    appearance: 'none',
    WebkitAppearance: 'none',
} as unknown as TextStyle;

const stylesheet = StyleSheet.create((theme) => ({
    // Edges line up with the list's cards; the list's own header spacing sits below.
    container: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: resolveItemGroupContentHorizontalInsetPx(),
        paddingTop: 2,
        paddingBottom: 4,
    },
    field: {
        flex: 1,
        minWidth: 0,
        height: SEARCH_FIELD_HEIGHT_PX,
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 10,
        paddingRight: 8,
        gap: 7,
        borderRadius: 10,
        backgroundColor: theme.colors.segmentedControl.trackBackground,
    },
    input: {
        flex: 1,
        minWidth: 0,
        height: SEARCH_FIELD_HEIGHT_PX,
        padding: 0,
        margin: 0,
        color: theme.colors.text.primary,
    },
    // One fixed slot, so the input keeps its width while the busy indicator replaces the clear control.
    trailingSlot: {
        width: 18,
        height: 20,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
}));

/**
 * The session list's one row of controls: its search field, then what filters and arranges the list.
 *
 * It sits above the virtualized list, never in it: filtering, recycling and rows scrolling
 * offscreen cannot unmount the focused input.
 */
export const SessionListSearchBar = React.memo(function SessionListSearchBar(props: Readonly<{
    query: string;
    trailingAccessory?: React.ReactNode;
    onQueryChange: (query: string) => void;
    controls: React.ReactNode;
}>) {
    const { onQueryChange, trailingAccessory } = props;
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const showTrailingAccessory = trailingAccessory != null && trailingAccessory !== false;

    const clearQuery = React.useCallback(() => onQueryChange(''), [onQueryChange]);
    const handleKeyPress = React.useCallback((event: { nativeEvent?: { key?: string } }) => {
        if (event.nativeEvent?.key === 'Escape') clearQuery();
    }, [clearQuery]);

    return (
        <View testID="session-list-search-bar" style={styles.container}>
            <View style={styles.field}>
                <Icon name="magnifying-glass" size={16} color={theme.colors.text.secondary} />
                <TextInput
                    testID="session-list-search-input"
                    accessibilityLabel={t('sessionsList.searchSessions')}
                    placeholder={t('sessionsList.searchSessionsPlaceholder')}
                    placeholderTextColor={theme.colors.text.tertiary}
                    value={props.query}
                    onChangeText={onQueryChange}
                    onKeyPress={handleKeyPress}
                    returnKeyType="search"
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, SEARCH_INPUT_CHROME_RESET_STYLE]}
                />
                <View testID="session-list-search-trailing-accessory" style={styles.trailingSlot}>
                    {showTrailingAccessory ? (
                        <View
                            pointerEvents="none"
                            accessibilityElementsHidden={true}
                            importantForAccessibility="no-hide-descendants"
                        >
                            {trailingAccessory}
                        </View>
                    ) : props.query.length > 0 ? (
                        <Pressable
                            testID="session-list-search-clear"
                            accessibilityRole="button"
                            accessibilityLabel={t('common.clearSearch')}
                            onPress={clearQuery}
                            hitSlop={10}
                            style={styles.trailingSlot}
                        >
                            <Icon name="x-circle" size={16} color={theme.colors.text.tertiary} />
                        </Pressable>
                    ) : null}
                </View>
            </View>
            {props.controls}
        </View>
    );
});
