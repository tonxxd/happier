import * as React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { StepSlider } from '@/components/ui/forms/StepSlider';
import { Switch } from '@/components/ui/forms/Switch';
import { Icon } from '@/components/ui/icons/Icon';
import { SegmentedTabBar } from '@/components/ui/navigation/SegmentedTabBar';
import { MarqueeText } from '@/components/ui/text/MarqueeText';
import { Text } from '@/components/ui/text/Text';
import { Typography } from '@/constants/Typography';
import type {
    SessionConfigOptionControl,
    SessionConfigOptionValueId,
} from '@/sync/domains/sessionControl/configOptionsControl';
import {
    resolveBooleanConfigOptionNextValue,
    resolveBooleanConfigOptionValue,
    resolveConfigOptionPresentation,
    resolveFastConfigOptionToggle,
} from '@/sync/domains/sessionControl/configOptionsControl';
import { t } from '@/text';

const TEST_ID_PREFIX = 'model-picker-overlay-selected-option-control';
const TOUCH_TARGET_SIZE = Platform.OS === 'android' ? 48 : 44;

/** What the chosen option is set to: its name, effort on a slider, Fast as a bolt, then any other setting. */
export function SelectedOptionPanel(props: Readonly<{
    label: string;
    controls: ReadonlyArray<SessionConfigOptionControl>;
    onSelectValue?: (configId: string, valueId: SessionConfigOptionValueId) => void;
}>) {
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const [previewedEffort, setPreviewedEffort] = React.useState<string | null>(null);

    const presented = props.controls.map((control) => ({
        control,
        presentation: resolveConfigOptionPresentation(control.option),
    }));
    const effort = presented.find((entry) => entry.presentation === 'effort')?.control ?? null;
    const fast = presented.find((entry) => entry.presentation === 'fast')?.control ?? null;
    const others = presented.filter((entry) => entry.control !== effort && entry.control !== fast);

    const effortSteps = React.useMemo(() => (
        (effort?.option.options ?? []).map((choice) => ({ value: choice.value, label: choice.name }))
    ), [effort?.option.options]);
    const effortValue = previewedEffort ?? effort?.effectiveValue ?? null;
    const effortLabel = effort?.disabled
        ? null
        : effortSteps.find((step) => step.value === effortValue)?.label ?? null;
    const fastToggle = fast ? resolveFastConfigOptionToggle(fast.option) : null;
    const fastOn = fastToggle !== null && fast?.effectiveValue === fastToggle.onValue;

    return (
        <View testID="model-picker-overlay-selected-controls" style={styles.panel}>
            <View style={styles.titleRow}>
                <View
                    testID="model-picker-overlay-selection-title"
                    accessible
                    accessibilityLabel={effortLabel ? `${props.label}, ${effortLabel}` : props.label}
                    style={styles.titleTextRow}
                >
                    <MarqueeText repeat="always" textStyle={styles.title}>{props.label}</MarqueeText>
                    {effortLabel ? <Text numberOfLines={1} style={styles.titleEffort}>{effortLabel}</Text> : null}
                </View>
                {fast && fastToggle ? (
                    <Pressable
                        testID={`${TEST_ID_PREFIX}-fast:${fast.option.id}`}
                        accessibilityRole="switch"
                        accessibilityLabel={fastToggle.label}
                        accessibilityState={{ checked: fastOn, disabled: fast.disabled === true }}
                        disabled={fast.disabled === true}
                        onPress={() => props.onSelectValue?.(fast.option.id, fastOn ? fastToggle.offValue : fastToggle.onValue)}
                        style={({ pressed }) => [styles.fastButton, pressed ? styles.pressed : null]}
                    >
                        <View style={[styles.fastBadge, fastOn ? styles.fastBadgeOn : null]}>
                            <Icon
                                name="lightning"
                                size={18}
                                weight={fastOn ? 'fill' : 'regular'}
                                color={fastOn ? theme.colors.switch.thumb.active : theme.colors.text.secondary}
                            />
                        </View>
                    </Pressable>
                ) : null}
            </View>
            {effort ? (
                <View testID={`${TEST_ID_PREFIX}:${effort.option.id}`}>
                    <StepSlider
                        testID={`${TEST_ID_PREFIX}-slider:${effort.option.id}`}
                        accessibilityLabel={effort.option.name}
                        steps={effortSteps}
                        value={effort.effectiveValue}
                        disabled={effort.disabled === true}
                        onPreview={setPreviewedEffort}
                        onChange={(valueId) => props.onSelectValue?.(effort.option.id, valueId)}
                    />
                    {effort.disabled ? <OverriddenNote control={effort} /> : null}
                </View>
            ) : null}
            {others.map(({ control, presentation }) => (
                presentation === 'switch' ? (
                    <View key={control.option.id} testID={`${TEST_ID_PREFIX}:${control.option.id}`} style={styles.switchRow}>
                        <Text numberOfLines={1} style={styles.settingName}>{control.option.name}</Text>
                        <Switch
                            testID={`${TEST_ID_PREFIX}-switch:${control.option.id}`}
                            accessibilityLabel={control.option.name}
                            accessibilityHint={control.option.description}
                            value={resolveBooleanConfigOptionValue(control.option, control.effectiveValue)}
                            onValueChange={(next) => props.onSelectValue?.(
                                control.option.id,
                                resolveBooleanConfigOptionNextValue(control.option, next),
                            )}
                            compact
                        />
                    </View>
                ) : (
                    <View key={control.option.id} testID={`${TEST_ID_PREFIX}:${control.option.id}`} style={styles.choiceGroup}>
                        <Text numberOfLines={1} style={styles.settingName}>{control.option.name}</Text>
                        {control.disabled ? <OverriddenNote control={control} /> : null}
                        <View
                            style={control.disabled ? styles.dimmed : null}
                            pointerEvents={control.disabled ? 'none' : 'auto'}
                        >
                            <SegmentedTabBar
                                tabs={(control.option.options ?? []).map((choice) => ({ id: choice.value, label: choice.name }))}
                                activeTabId={control.effectiveValue}
                                onSelectTab={(tabId) => {
                                    if (!control.disabled) props.onSelectValue?.(control.option.id, tabId);
                                }}
                                testIDPrefix={`${TEST_ID_PREFIX}-option:${control.option.id}`}
                                compact
                            />
                        </View>
                    </View>
                )
            ))}
        </View>
    );
}

function OverriddenNote(props: Readonly<{ control: SessionConfigOptionControl }>) {
    return (
        <Text testID={`${TEST_ID_PREFIX}-overridden:${props.control.option.id}`} style={stylesheet.note}>
            {t('agentInput.acp.optionOverriddenBy', { name: props.control.disabledByOptionName ?? '' })}
        </Text>
    );
}

const stylesheet = StyleSheet.create((theme) => ({
    panel: {
        gap: 4,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: TOUCH_TARGET_SIZE,
        gap: 8,
    },
    titleTextRow: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 6,
    },
    title: {
        fontSize: 15,
        color: theme.colors.text.primary,
        ...Typography.default('semiBold'),
    },
    titleEffort: {
        flexShrink: 0,
        fontSize: 15,
        color: theme.colors.text.secondary,
        // Providers name some levels in lowercase.
        textTransform: 'capitalize',
    },
    fastButton: {
        width: TOUCH_TARGET_SIZE,
        height: TOUCH_TARGET_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
    },
    fastBadge: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: theme.colors.surface.inset,
    },
    fastBadgeOn: {
        backgroundColor: theme.colors.switch.track.active,
    },
    pressed: {
        opacity: 0.7,
    },
    switchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: TOUCH_TARGET_SIZE,
        gap: 8,
    },
    choiceGroup: {
        gap: 4,
        paddingVertical: 4,
    },
    settingName: {
        flexShrink: 1,
        fontSize: 14,
        color: theme.colors.text.primary,
    },
    note: {
        fontSize: 12,
        color: theme.colors.text.secondary,
    },
    dimmed: {
        opacity: 0.4,
    },
}));
