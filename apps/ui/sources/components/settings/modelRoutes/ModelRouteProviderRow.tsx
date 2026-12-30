import * as React from 'react';
import { Platform, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { Switch } from '@/components/ui/forms/Switch';
import { Icon } from '@/components/ui/icons/Icon';
import { ExpandableItem } from '@/components/ui/lists/ExpandableItem';
import { Item } from '@/components/ui/lists/Item';
import { ItemRowActions } from '@/components/ui/lists/ItemRowActions';
import type { useListInlineReorder } from '@/components/ui/lists/useListInlineReorder';
import type { Machine } from '@/sync/domains/state/storageTypes';
import { t } from '@/text';

import type { ModelRouteProviderDraft } from './modelRouteProviderDraft';
import { ModelRouteProviderFields } from './ModelRouteProviderFields';

const styles = StyleSheet.create({
    trailing: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    handle: { paddingHorizontal: 4, cursor: 'pointer' },
});

const HANDLE_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 } as const;

export function ModelRouteProviderRow(props: Readonly<{
    draft: ModelRouteProviderDraft;
    index: number;
    count: number;
    expanded: boolean;
    machines: readonly Machine[];
    reorder: ReturnType<typeof useListInlineReorder>;
    onExpandedChange: (expanded: boolean) => void;
    onChange: (next: ModelRouteProviderDraft) => void;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
}>) {
    const { draft, index, count, expanded, reorder } = props;
    const { theme } = useUnistyles();
    const testID = `settings.modelRoute.provider.${draft.id}`;
    const title = draft.name.trim() || t('settingsModelRoutes.newProvider');
    const gesture = reorder.gestureForRow(draft.id, index);

    // The handle sits inside the pressable header, so letting go of it must not also open the row.
    const suppressPressRef = React.useRef(false);
    const suppressPress = Platform.OS === 'web' ? () => { suppressPressRef.current = true; } : undefined;
    const toggle = () => {
        const suppressed = suppressPressRef.current;
        suppressPressRef.current = false;
        if (!suppressed) props.onExpandedChange(!expanded);
    };

    return (
        <Animated.View style={reorder.animatedStyleForRow(draft.id)} onLayout={(event) => reorder.onRowLayout(draft.id, event)}>
            <ExpandableItem
                expanded={expanded}
                onExpandedChange={props.onExpandedChange}
                showDivider={index < count - 1}
                header={(
                    <Item
                        testID={testID}
                        title={title}
                        subtitle={draft.model || undefined}
                        accessibilityRole="button"
                        webRole="group"
                        accessibilityState={{ expanded }}
                        showChevron={false}
                        showDivider={false}
                        onPress={toggle}
                        rightElement={(
                            <View style={styles.trailing}>
                                <Switch
                                    testID={`${testID}.enabled`}
                                    accessibilityLabel={t('settingsModelRoutes.useProvider', { name: title })}
                                    value={draft.enabled}
                                    onValueChange={(enabled) => props.onChange({ ...draft, enabled })}
                                />
                                <ItemRowActions
                                    title={title}
                                    iconSize={18}
                                    compactThreshold={Number.POSITIVE_INFINITY}
                                    compactActionIds={[]}
                                    overflowTriggerTestID={`${testID}.actions`}
                                    actions={[
                                        {
                                            id: 'move-up',
                                            title: t('connectedServices.pools.detail.moveUp'),
                                            icon: 'arrow-up',
                                            disabled: index === 0,
                                            onPress: () => props.onMove(-1),
                                        },
                                        {
                                            id: 'move-down',
                                            title: t('connectedServices.pools.detail.moveDown'),
                                            icon: 'arrow-down',
                                            disabled: index === count - 1,
                                            onPress: () => props.onMove(1),
                                        },
                                        {
                                            id: 'remove',
                                            title: t('common.remove'),
                                            icon: 'minus-circle',
                                            destructive: true,
                                            onPress: props.onRemove,
                                        },
                                    ]}
                                />
                                {gesture ? (
                                    <GestureDetector gesture={gesture}>
                                        <View
                                            testID={`${testID}.handle`}
                                            hitSlop={HANDLE_HIT_SLOP}
                                            onPointerDown={suppressPress}
                                            onPointerUp={suppressPress}
                                            onPointerCancel={suppressPress}
                                            style={styles.handle}
                                        >
                                            <Icon name="list" size={20} color={theme.colors.text.tertiary} />
                                        </View>
                                    </GestureDetector>
                                ) : null}
                                <Icon name={expanded ? 'caret-down' : 'caret-right'} size={16} color={theme.colors.text.secondary} />
                            </View>
                        )}
                    />
                )}
            >
                <ModelRouteProviderFields draft={draft} machines={props.machines} onChange={props.onChange} testID={testID} />
            </ExpandableItem>
        </Animated.View>
    );
}
