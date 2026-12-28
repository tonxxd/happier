import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { DropdownMenu, type DropdownMenuItem } from '@/components/ui/forms/dropdown/DropdownMenu';
import { t } from '@/text';
import { Icon } from '@/components/ui/icons/Icon';

const TAG_FILTER_ITEM_PREFIX = 'session-list-tag-filter:';
// The buttons touch, so their extra touch area only grows up and down.
const VERTICAL_HIT_SLOP = { top: 5, bottom: 5 } as const;
const stylesheet = StyleSheet.create({
    controls: {
        flexDirection: 'row' as const,
        alignItems: 'center' as const,
    },
    iconButton: {
        width: 32,
        height: 34,
        alignItems: 'center' as const,
        justifyContent: 'center' as const,
    },
});

function stopPressEventPropagation(event: unknown): void {
    if (!event || typeof event !== 'object' || !('stopPropagation' in event)) return;
    const stopPropagation = (event as { stopPropagation?: () => void }).stopPropagation;
    if (typeof stopPropagation === 'function') {
        (event as { stopPropagation: () => void }).stopPropagation();
    }
}

function resolveTagFromItemId(itemId: string): string | null {
    if (!itemId.startsWith(TAG_FILTER_ITEM_PREFIX)) return null;
    const tag = itemId.slice(TAG_FILTER_ITEM_PREFIX.length);
    return tag.length > 0 ? tag : null;
}

/** What narrows and arranges the session list, beside its search field. */
export const SessionListFilterControls = React.memo(function SessionListFilterControls(props: Readonly<{
    allKnownTags: ReadonlyArray<string>;
    selectedTags: ReadonlyArray<string>;
    onSelectedTagsChange: (tags: string[]) => void;
    viewMenu: React.ReactNode;
}>) {
    const {
        allKnownTags,
        onSelectedTagsChange,
        selectedTags,
        viewMenu,
    } = props;
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const [tagMenuOpen, setTagMenuOpen] = React.useState(false);
    const iconColor = theme.colors.text.secondary;
    const activeIconColor = theme.colors.accent.blue;
    const selectedTagSet = React.useMemo(() => new Set(selectedTags), [selectedTags]);

    const tagItems = React.useMemo((): DropdownMenuItem[] => allKnownTags.map((tag) => {
        const selected = selectedTagSet.has(tag);
        return {
            id: `${TAG_FILTER_ITEM_PREFIX}${tag}`,
            title: tag,
            icon: <Icon name="tag" size={14} color={selected ? activeIconColor : iconColor} />,
            rightElement: selected
                ? <Icon name="check" size={14} color={activeIconColor} />
                : null,
        };
    }), [activeIconColor, allKnownTags, iconColor, selectedTagSet]);

    const handleTagSelect = React.useCallback((itemId: string) => {
        const tag = resolveTagFromItemId(itemId);
        if (!tag) return;
        const nextTags = selectedTagSet.has(tag)
            ? selectedTags.filter((item) => item !== tag)
            : [...selectedTags, tag];
        onSelectedTagsChange(nextTags);
    }, [onSelectedTagsChange, selectedTagSet, selectedTags]);

    return (
        <View style={styles.controls}>
            {allKnownTags.length > 0 ? (
                <DropdownMenu
                    open={tagMenuOpen}
                    onOpenChange={setTagMenuOpen}
                    items={tagItems}
                    onSelect={handleTagSelect}
                    selectedId={selectedTags[0] ?? null}
                    placement="left"
                    variant="slim"
                    search={allKnownTags.length > 8}
                    searchPlaceholder={t('sessionTags.searchOrAddPlaceholder')}
                    closeOnSelect={false}
                    matchTriggerWidth={false}
                    maxWidthCap={220}
                    showCategoryTitles={false}
                    popoverPortalWebTarget="body"
                    trigger={({ toggle }) => (
                        <Pressable
                            testID="session-list-tag-filter-trigger"
                            accessibilityRole="button"
                            accessibilityLabel={t('sessionsList.filterByTags')}
                            onPress={(event) => {
                                stopPressEventPropagation(event);
                                toggle();
                            }}
                            hitSlop={VERTICAL_HIT_SLOP}
                            style={styles.iconButton}
                        >
                            <Icon
                                name="tag"
                                size={20}
                                color={selectedTags.length > 0 ? activeIconColor : iconColor}
                            />
                        </Pressable>
                    )}
                />
            ) : null}
            {viewMenu}
        </View>
    );
});
