import React from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { MarqueeText } from '@/components/ui/text/MarqueeText';
import { Text, TextInput } from '@/components/ui/text/Text';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { normalizeNodeForView } from '@/components/ui/rendering/normalizeNodeForView';
import type {
    SessionConfigOptionControl,
    SessionConfigOptionValueId,
} from '@/sync/domains/sessionControl/configOptionsControl';
import { t } from '@/text';
import { readNonBlankSessionControlIdentifier } from '@/sync/domains/sessionControl/opaqueIdentifiers';
import { Typography } from '@/constants/Typography';
import { Icon } from '@/components/ui/icons/Icon';

import { OptionPickerCloseContext } from './OptionPickerCloseContext';
import { SelectedOptionPanel } from './SelectedOptionPanel';

type WebHoverablePressableState = Readonly<{
    pressed: boolean;
    hovered?: boolean;
}>;

export type OptionPickerOption = Readonly<{
    value: string;
    label: string;
    icon?: React.ReactNode;
    trailingStatusIcon?: React.ReactNode;
    accessibilityLabel?: string;
    /** Always searchable; shown only to tell apart options that share a label. */
    description?: string;
}>;

export type OptionPickerProbeState = Readonly<{
    phase: 'idle' | 'loading' | 'refreshing';
    error?: boolean;
    onRefresh?: () => void;
    refreshAccessibilityLabel?: string;
    loadingAccessibilityLabel?: string;
    refreshingAccessibilityLabel?: string;
}>;

export type OptionPickerFavoriteOptions = Readonly<{
    values: ReadonlySet<string>;
    isFavoritable?: (option: OptionPickerOption) => boolean;
    onToggle: (option: OptionPickerOption) => void;
    getAccessibilityLabel?: (option: OptionPickerOption, isFavorite: boolean) => string;
}>;

export type OptionPickerOverlayProps = Readonly<{
    title: string;
    notes?: ReadonlyArray<string>;
    summary?: React.ReactNode;
    summaryTestID?: string;
    headerAccessory?: React.ReactNode;
    /** Settings that belong below the options and scroll with them. */
    listFooter?: React.ReactNode;
    options: ReadonlyArray<OptionPickerOption>;
    selectedValue: string;
    emptyText: string;
    canEnterCustomValue: boolean;
    customLabel?: string;
    customDescription?: string;
    searchPlaceholder?: string;
    optionTestIDPrefix?: string;
    refreshTestID?: string;
    favoriteOptions?: OptionPickerFavoriteOptions;
    selectedOptionControls?: ReadonlyArray<SessionConfigOptionControl>;
    onSelectOptionControlValue?: (configId: string, valueId: SessionConfigOptionValueId) => void;
    onSelect: (value: string) => void;
    onSubmitCustomValue?: (value: string) => void | Promise<void>;
    probe?: OptionPickerProbeState;
}>;

/** Below this many options the whole list is readable at a glance. */
const SEARCH_MIN_OPTIONS = 5;
const ROW_MIN_HEIGHT = Platform.OS === 'android' ? 48 : 44;

function findRepeatedLabels(options: ReadonlyArray<OptionPickerOption>): ReadonlySet<string> {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const { label } of options) (seen.has(label) ? repeated : seen).add(label);
    return repeated;
}

/**
 * One plain list of names with search on top and the chosen option's settings below it.
 *
 * Only the names scroll: inside a height-bounded parent the search field and the settings stay put.
 */

export function OptionPickerOverlay(props: OptionPickerOverlayProps) {
    const styles = stylesheet;
    const { theme } = useUnistyles();
    const transientStyles = React.useMemo(() => ({
        rowSelected: { backgroundColor: theme.colors.surface.selected },
        rowHovered: { backgroundColor: theme.colors.surface.pressed },
        rowPressed: { opacity: 0.86 },
        refreshIconButtonPressed: { backgroundColor: theme.colors.surface.pressed },
        refreshIconButtonDisabled: { opacity: 0.6 },
    }), [
        theme.colors.surface.pressed,
        theme.colors.surface.selected,
    ]);
    const [query, setQuery] = React.useState('');
    const optionValues = React.useMemo(() => {
        return new Set(props.options.map((option) => option.value));
    }, [props.options]);

    const probe = props.probe;
    const shouldRenderProbeControl = probe ? typeof probe.onRefresh === 'function' || probe.phase !== 'idle' : false;
    const showSearch = props.options.length >= SEARCH_MIN_OPTIONS;
    const searchInputRef = React.useRef<React.ElementRef<typeof TextInput> | null>(null);
    const searchFocusedRef = React.useRef(false);
    // The field appears once enough options have loaded. It takes the focus only that first time, so a
    // later refresh never pulls the cursor out of another field, and never on phones, where the
    // software keyboard would cover half of the list.
    React.useEffect(() => {
        if (Platform.OS !== 'web' || !showSearch || searchFocusedRef.current) return;
        searchFocusedRef.current = true;
        searchInputRef.current?.focus?.();
    }, [showSearch]);
    const normalizedQuery = query.trim().toLowerCase();
    const queryTerms = React.useMemo(() => normalizedQuery.split(/\s+/).filter(Boolean), [normalizedQuery]);
    const notes = props.notes ?? [];
    const optionTestIDPrefix = props.optionTestIDPrefix ?? 'model-picker-overlay-option';
    const refreshTestID = props.refreshTestID ?? 'model-picker-overlay-refresh';
    const selectedIndicatorColor = theme.dark ? theme.colors.text.primary : theme.colors.button.primary.background;
    const selectedValue = readNonBlankSessionControlIdentifier(props.selectedValue) ?? '';
    const selectedCustomValue = props.canEnterCustomValue && selectedValue.length > 0 && !optionValues.has(selectedValue)
        ? selectedValue
        : '';
    const [customValue, setCustomValue] = React.useState(selectedCustomValue);
    const [customEditorVisible, setCustomEditorVisible] = React.useState(selectedCustomValue.length > 0);
    const customEditorOpenReasonRef = React.useRef<'selected-custom' | 'manual' | null>(
        selectedCustomValue.length > 0 ? 'selected-custom' : null,
    );
    const lastCommittedCustomValueRef = React.useRef<string>(selectedCustomValue);
    const previousSelectedValueRef = React.useRef(selectedValue);
    // Dismissing the picker unmounts a still-focused input without firing `onBlur` on either
    // React Native or React Native Web, so the unmount path has to flush the pending value.
    // `commitCustomValue` is idempotent, so a blur followed by unmount commits once. Seeded
    // neutral and refreshed on every render below, so it can live above the code that resets it.
    const pendingCustomCommitRef = React.useRef<{
        visible: boolean;
        value: string;
        commit: (raw: string) => void;
    }>({ visible: false, value: '', commit: () => {} });

    /**
     * Forget an in-progress custom model draft.
     *
     * Called wherever a listed option supersedes the custom selection — through this picker or
     * from outside it. Hiding the editor is not enough: a surviving draft is revived when the
     * editor reopens and a later dismiss commits it over the real selection. Clearing the
     * last-committed marker matters too, or re-choosing that same custom id afterwards is
     * swallowed as a duplicate.
     */
    // Pressing another control blurs the focused input BEFORE that control's press handler runs.
    // Without this, tapping a listed option commits the half-typed draft first and publishes an
    // unintended intermediate model change before the option the user actually chose.
    const selectionPressPendingRef = React.useRef(false);

    const abandonCustomDraft = React.useCallback(() => {
        selectionPressPendingRef.current = false;
        pendingCustomCommitRef.current = { ...pendingCustomCommitRef.current, visible: false, value: '' };
        lastCommittedCustomValueRef.current = '';
        setCustomValue('');
    }, []);
    const probeHintText = React.useMemo(() => {
        if (!probe || probe.phase === 'idle') return null;
        if (props.options.length > 1 || props.canEnterCustomValue) return null;
        return probe.phase === 'loading'
            ? (probe.loadingAccessibilityLabel ?? t('modelPickerOverlay.loadingModelsA11y'))
            : (probe.refreshingAccessibilityLabel ?? t('modelPickerOverlay.refreshingModelsA11y'));
    }, [
        probe,
        props.canEnterCustomValue,
        props.options.length,
    ]);

    React.useEffect(() => {
        const previousSelectedValue = previousSelectedValueRef.current;
        previousSelectedValueRef.current = selectedValue;

        if (selectedCustomValue.length > 0) {
            setCustomValue(selectedCustomValue);
            setCustomEditorVisible(true);
            customEditorOpenReasonRef.current = 'selected-custom';
            lastCommittedCustomValueRef.current = selectedCustomValue;
            return;
        }
        if (optionValues.has(selectedValue)) {
            if (customEditorOpenReasonRef.current === 'selected-custom') {
                customEditorOpenReasonRef.current = null;
                setCustomEditorVisible(false);
                return;
            }
            if (customEditorVisible && previousSelectedValue === selectedValue) {
                return;
            }
            customEditorOpenReasonRef.current = null;
            setCustomEditorVisible(false);
            abandonCustomDraft();
        }
    }, [abandonCustomDraft, customEditorVisible, optionValues, selectedCustomValue, selectedValue]);

    const filteredOptions = React.useMemo(() => {
        if (!showSearch || queryTerms.length === 0) return props.options;
        return props.options.filter((opt) => {
            const haystack = `${opt.label} ${opt.value} ${opt.description ?? ''}`.toLowerCase();
            return queryTerms.every((term) => haystack.includes(term));
        });
    }, [props.options, queryTerms, showSearch]);
    const repeatedLabels = React.useMemo(() => findRepeatedLabels(props.options), [props.options]);

    // The picker hangs above the composer, so a list that shrinks with its matches would slide the
    // search field away from the finger. While searching it asks for the height of the whole list, and
    // shrinks to the room there is, which changes as the keyboard comes and goes.
    const wholeListHeightRef = React.useRef<number | null>(null);
    const searching = showSearch && queryTerms.length > 0;

    const requestClose = React.useContext(OptionPickerCloseContext);
    const handleSelectOption = React.useCallback((nextValue: string) => {
        customEditorOpenReasonRef.current = null;
        // Synchronously, before `onSelect`: a host that unmounts inside it never runs the passive
        // effect that refreshes the pending-commit ref.
        abandonCustomDraft();
        setCustomEditorVisible(false);
        props.onSelect(nextValue);
        requestClose?.();
    }, [abandonCustomDraft, props, requestClose]);

    const commitCustomValue = React.useCallback((raw: string) => {
        const normalized = readNonBlankSessionControlIdentifier(raw);
        if (!normalized) return;
        if (lastCommittedCustomValueRef.current === normalized) return;
        lastCommittedCustomValueRef.current = normalized;
        if (props.onSubmitCustomValue) {
            void props.onSubmitCustomValue(normalized);
            return;
        }
        props.onSelect(normalized);
    }, [props]);

    React.useEffect(() => {
        pendingCustomCommitRef.current = {
            visible: customEditorVisible,
            value: customValue,
            commit: commitCustomValue,
        };
    });
    React.useEffect(() => () => {
        const pending = pendingCustomCommitRef.current;
        if (!pending.visible) return;
        pending.commit(pending.value);
    }, []);

    const handleCustomValueChange = React.useCallback((next: string) => {
        // Only update local editor state while typing. Committing on every keystroke
        // pushes the value up to the parent, which regenerates the picker option list
        // (with a fresh detail-content closure) and remounts this input — dropping the
        // keyboard after each character. Commit happens on submit/blur instead.
        setCustomValue(next);
    }, []);

    const listedSelection = customEditorVisible
        ? null
        : props.options.find((option) => option.value === props.selectedValue) ?? null;
    const hasHeaderActions = Boolean(props.headerAccessory) || shouldRenderProbeControl;
    const probeActivityLabel = probe?.phase === 'loading'
        ? (probe.loadingAccessibilityLabel ?? t('modelPickerOverlay.loadingModelsA11y'))
        : (probe?.refreshingAccessibilityLabel ?? t('modelPickerOverlay.refreshingModelsA11y'));
    const probeSpinner = (
        <ActivitySpinner size="small" color={theme.colors.text.secondary} accessibilityLabel={probeActivityLabel} />
    );

    const renderRow = (option: OptionPickerOption) => {
        const isSelected = listedSelection?.value === option.value;
        const isFavorite = props.favoriteOptions?.values.has(option.value) === true;
        const canToggleFavorite = (isSelected || isFavorite)
            && Boolean(props.favoriteOptions)
            && (props.favoriteOptions?.isFavoritable?.(option) ?? true);
        return (
            <Pressable
                key={option.value}
                testID={`${optionTestIDPrefix}:${option.value}`}
                onPressIn={() => { selectionPressPendingRef.current = true; }}
                onPress={() => handleSelectOption(option.value)}
                accessibilityRole="button"
                accessibilityLabel={option.accessibilityLabel}
                accessibilityState={{ selected: isSelected }}
                style={(state) => {
                    // RN Web exposes `hovered` in the Pressable state callback, but `react-native` types do not model it.
                    const hovered = (state as WebHoverablePressableState).hovered === true;
                    return [
                        styles.optionRow,
                        isSelected ? transientStyles.rowSelected : null,
                        !isSelected && hovered ? transientStyles.rowHovered : null,
                        state.pressed ? transientStyles.rowPressed : null,
                    ];
                }}
            >
                {option.icon ? (
                    <View testID={`${optionTestIDPrefix}-icon:${option.value}`} style={styles.rowIcon}>
                        {normalizeNodeForView(option.icon)}
                    </View>
                ) : null}
                <View style={styles.rowText}>
                    <MarqueeText repeat="always" textStyle={[styles.rowTitle, isSelected ? styles.rowTitleSelected : null]}>
                        {option.label}
                    </MarqueeText>
                    {option.description && repeatedLabels.has(option.label) ? (
                        <MarqueeText repeat="always" textStyle={styles.rowDescription}>{option.description}</MarqueeText>
                    ) : null}
                </View>
                <View
                    testID={isSelected ? `model-picker-overlay-option-selected-indicator:${option.value}` : undefined}
                    pointerEvents="box-none"
                    style={styles.rowTrailing}
                >
                    {option.trailingStatusIcon ? (
                        <View
                            testID={`${optionTestIDPrefix}-status-icon:${option.value}`}
                            pointerEvents="none"
                            style={styles.rowMark}
                        >
                            {normalizeNodeForView(option.trailingStatusIcon)}
                        </View>
                    ) : null}
                    {canToggleFavorite ? (
                        <Pressable
                            testID={`${optionTestIDPrefix}-favorite:${option.value}`}
                            accessibilityRole="button"
                            accessibilityLabel={
                                props.favoriteOptions?.getAccessibilityLabel?.(option, isFavorite)
                                ?? (isFavorite
                                    ? t('profiles.actions.removeFromFavorites')
                                    : t('profiles.actions.addToFavorites'))
                            }
                            hitSlop={8}
                            onPress={(event) => {
                                event?.stopPropagation?.();
                                props.favoriteOptions?.onToggle(option);
                            }}
                            style={styles.favoriteButton}
                        >
                            <Icon
                                name="star"
                                size={16}
                                color={isFavorite ? selectedIndicatorColor : theme.colors.text.secondary}
                                weight={isFavorite ? 'fill' : 'regular'}
                            />
                        </Pressable>
                    ) : null}
                    {isSelected ? (
                        <View style={styles.rowMark}>
                            <Icon name="check" size={16} color={theme.colors.text.primary} />
                        </View>
                    ) : null}
                </View>
            </Pressable>
        );
    };

    return (
        <View testID="model-picker-overlay" style={styles.section}>
            {showSearch || hasHeaderActions ? (
                <View style={styles.headerRow}>
                    {showSearch ? (
                        <View style={styles.searchField}>
                            <Icon name="magnifying-glass" size={16} color={theme.colors.text.secondary} />
                            <TextInput
                                ref={searchInputRef}
                                testID="model-picker-overlay-search"
                                value={query}
                                onChangeText={setQuery}
                                placeholder={props.searchPlaceholder ?? t('modelPickerOverlay.searchPlaceholder')}
                                placeholderTextColor={theme.colors.input.placeholder}
                                autoCorrect={false}
                                autoCapitalize="none"
                                style={styles.searchInput}
                            />
                        </View>
                    ) : (
                        <Text style={styles.title}>{props.title}</Text>
                    )}
                    {hasHeaderActions ? (
                        <View style={styles.headerActions}>
                            {props.headerAccessory ? <View>{props.headerAccessory}</View> : null}
                            {probe && typeof probe.onRefresh === 'function' ? (
                                <Pressable
                                    testID={refreshTestID}
                                    onPress={probe.phase === 'idle' ? probe.onRefresh : undefined}
                                    style={({ pressed }) => [
                                        styles.refreshButton,
                                        pressed && probe.phase === 'idle' ? transientStyles.refreshIconButtonPressed : null,
                                        probe.phase !== 'idle' ? transientStyles.refreshIconButtonDisabled : null,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={probe.refreshAccessibilityLabel ?? t('modelPickerOverlay.refreshModelsA11y')}
                                    hitSlop={6}
                                >
                                    {probe.phase === 'idle'
                                        ? <Icon name="arrow-clockwise" size={18} color={theme.colors.text.secondary} />
                                        : probeSpinner}
                                </Pressable>
                            ) : shouldRenderProbeControl ? (
                                <View style={styles.refreshButton}>{probeSpinner}</View>
                            ) : null}
                        </View>
                    ) : null}
                </View>
            ) : null}
            {(props.options.length > 0 || props.canEnterCustomValue) ? (
                <ScrollView
                    testID="model-picker-overlay-list"
                    style={[styles.list, searching && wholeListHeightRef.current !== null
                        ? { height: wholeListHeightRef.current }
                        : null]}
                    keyboardShouldPersistTaps="handled"
                    nestedScrollEnabled
                    onContentSizeChange={(_width, height) => {
                        if (!searching) wholeListHeightRef.current = height;
                    }}
                >
                    {filteredOptions.map(renderRow)}
                    {filteredOptions.length === 0 && props.options.length > 0 ? (
                        <Text testID="model-picker-overlay-no-matches" style={styles.emptyText}>{t('common.noMatches')}</Text>
                    ) : null}
                {props.canEnterCustomValue ? (
                    <Pressable
                        testID="model-picker-overlay-custom"
                        onPress={() => {
                            if (customEditorVisible) return;
                            customEditorOpenReasonRef.current = selectedCustomValue.length > 0 ? 'selected-custom' : 'manual';
                            setCustomEditorVisible(true);
                            if (selectedCustomValue.length > 0) {
                                setCustomValue(selectedCustomValue);
                            }
                        }}
                        style={(state) => {
                            const { pressed } = state;
                            // RN Web exposes `hovered` in the Pressable state callback, but `react-native` types do not model it.
                            const hovered = (state as WebHoverablePressableState).hovered === true;
                            return [
                                styles.customEntryRow,
                                customEditorVisible ? transientStyles.rowSelected : null,
                                !customEditorVisible && hovered ? transientStyles.rowHovered : null,
                                pressed && !customEditorVisible ? transientStyles.rowPressed : null,
                            ];
                        }}
                    >
                        <View style={styles.customEntryHeader}>
                            <View style={styles.customEntryTextBlock}>
                                <Text style={[styles.rowTitle, customEditorVisible ? styles.rowTitleSelected : null]}>
                                    {props.customLabel ?? t('modelPickerOverlay.customTitle')}
                                </Text>
                                {props.customDescription ? (
                                    <Text style={styles.rowDescription}>
                                        {props.customDescription}
                                    </Text>
                                ) : null}
                            </View>
                            <View style={styles.rowMark}>
                                {customEditorVisible ? (
                                    <Icon
                                        name="check"
                                        size={16}
                                        color={theme.colors.text.primary}
                                    />
                                ) : null}
                            </View>
                        </View>
                        {customEditorVisible ? (
                            <View style={styles.customEditor}>
                                <TextInput
                                    testID="model-picker-overlay-custom-input"
                                    value={customValue}
                                    onChangeText={handleCustomValueChange}
                                    placeholder={t('agentInput.model.customPlaceholder')}
                                    placeholderTextColor={theme.colors.input?.placeholder ?? theme.colors.text.secondary}
                                    autoCorrect={false}
                                    autoCapitalize="none"
                                    onSubmitEditing={() => {
                                        commitCustomValue(customValue);
                                        if (readNonBlankSessionControlIdentifier(customValue)) requestClose?.();
                                    }}
                                    onBlur={() => {
                                        if (selectionPressPendingRef.current) {
                                            // Consume the flag: this blur belongs to a listed-option press,
                                            // whose handler discards the draft moments later.
                                            selectionPressPendingRef.current = false;
                                            return;
                                        }
                                        commitCustomValue(customValue);
                                    }}
                                    style={styles.customEditorInput}
                                />
                            </View>
                        ) : null}
                    </Pressable>
                ) : null}
                    {props.listFooter}
                </ScrollView>
            ) : (
                <Text style={styles.emptyText}>{props.emptyText}</Text>
            )}
            {listedSelection && (props.selectedOptionControls?.length ?? 0) > 0 ? (
                <SelectedOptionPanel
                    key={listedSelection.value}
                    label={listedSelection.label}
                    controls={props.selectedOptionControls ?? []}
                    onSelectValue={props.onSelectOptionControlValue}
                />
            ) : null}
            {props.summary || notes.length > 0 || probeHintText ? (
                <View testID={props.summaryTestID ?? 'model-picker-overlay-summary'}>
                    {typeof props.summary === 'string'
                        ? <Text style={styles.noteText}>{props.summary}</Text>
                        : props.summary}
                    {notes.map((note, idx) => (
                        <Text key={idx} style={styles.noteText}>{note}</Text>
                    ))}
                    {probeHintText ? <Text style={styles.noteText}>{probeHintText}</Text> : null}
                </View>
            ) : null}
        </View>
    );
}

const stylesheet = StyleSheet.create((theme) => ({
    section: {
        flexShrink: 1,
        minHeight: 0,
        gap: 8,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    title: {
        flex: 1,
        fontSize: 14,
        color: theme.colors.text.secondary,
    },
    searchField: {
        flex: 1,
        minWidth: 0,
        minHeight: ROW_MIN_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        borderRadius: ROW_MIN_HEIGHT / 2,
        backgroundColor: theme.colors.surface.inset,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        alignSelf: 'stretch',
        padding: 0,
        fontSize: 15,
        color: theme.colors.text.primary,
        ...Platform.select({ web: { outlineStyle: 'none' } as object }),
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        gap: 4,
    },
    refreshButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    list: {
        flexGrow: 0,
        flexShrink: 1,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: ROW_MIN_HEIGHT,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
    },
    rowIcon: {
        width: 24,
        height: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowText: {
        flex: 1,
        minWidth: 0,
    },
    rowTitle: {
        fontSize: 15,
        color: theme.colors.text.primary,
    },
    rowTitleSelected: {
        ...Typography.default('semiBold'),
    },
    rowDescription: {
        fontSize: 12,
        color: theme.colors.text.secondary,
    },
    rowTrailing: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    rowMark: {
        width: 20,
        height: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    favoriteButton: {
        width: 28,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    customEntryRow: {
        minHeight: ROW_MIN_HEIGHT,
        justifyContent: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
    },
    customEntryHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    customEntryTextBlock: {
        flex: 1,
        minWidth: 0,
    },
    customEditor: {
        paddingTop: 6,
    },
    customEditorInput: {
        minHeight: ROW_MIN_HEIGHT,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        fontSize: 15,
        color: theme.colors.text.primary,
    },
    noteText: {
        fontSize: 12,
        color: theme.colors.text.tertiary,
    },
    emptyText: {
        fontSize: 13,
        color: theme.colors.text.secondary,
        paddingHorizontal: 10,
        paddingVertical: 8,
    },
}));
