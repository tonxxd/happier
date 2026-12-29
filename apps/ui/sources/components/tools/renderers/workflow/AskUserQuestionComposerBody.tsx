import * as React from 'react';
import { Pressable, View } from 'react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import { PromptCardLayout } from '@/components/tools/shell/presentation/PromptCardLayout';
import { ActivitySpinner } from '@/components/ui/feedback/ActivitySpinner';
import { Icon } from '@/components/ui/icons/Icon';
import { Text, TextInput } from '@/components/ui/text/Text';
import { t } from '@/text';

import { useQuestionKeyboard } from './useQuestionKeyboard';

type ComposerQuestion = Readonly<{
    header: string;
    question: string;
    options: ReadonlyArray<Readonly<{ label: string; description?: string }>>;
    multiSelect: boolean;
    freeform?: Readonly<{ placeholder?: string; description?: string; multiline?: boolean }>;
}>;

/** The question that still needs an answer, looking onwards from the current one and then from the start. */
function findNextUnanswered(answered: readonly boolean[], current: number): number | null {
    for (let step = 1; step < answered.length; step += 1) {
        const index = (current + step) % answered.length;
        if (!answered[index]) return index;
    }
    return null;
}

/**
 * The question layout used above the message box: one question at a time, with compact numbered options.
 * Answers and submission belong to `AskUserQuestionView`; only the visible question is decided here.
 */
export function AskUserQuestionComposerBody(props: Readonly<{
    questions: readonly ComposerQuestion[];
    answered: readonly boolean[];
    selections: ReadonlyMap<number, ReadonlySet<number>>;
    freeformAnswers: ReadonlyMap<number, string>;
    canInteract: boolean;
    canSubmit: boolean;
    isSubmitting: boolean;
    /** Why the answer cannot be sent, or was not accepted. */
    notice: string | null;
    /** An extra way to answer, such as opening the terminal. */
    secondaryAction?: React.ReactNode;
    maxHeightPx?: number;
    onToggleOption: (questionIndex: number, optionIndex: number, multiSelect: boolean) => void;
    onChangeFreeform: (questionIndex: number, text: string) => void;
    onSubmit: () => void;
    onDismiss: () => void;
}>) {
    const { theme } = useUnistyles();
    const [requestedIndex, setIndex] = React.useState(0);
    const index = Math.min(requestedIndex, props.questions.length - 1);
    const question = props.questions[index]!;
    const options = Array.isArray(question.options) ? question.options : [];
    const selected = props.selections.get(index);
    const nextUnanswered = findNextUnanswered(props.answered, index);
    const isLast = index === props.questions.length - 1;
    const submitDisabled = !props.canSubmit || props.isSubmitting;
    /** The option marked with the arrow keys, for the question it was marked in. */
    const [marked, setMarked] = React.useState<Readonly<{ question: number; option: number }> | null>(null);
    const markedOption = marked?.question === index ? marked.option : null;

    const onPressOption = (optionIndex: number) => {
        const firstAnswer = !props.answered[index];
        props.onToggleOption(index, optionIndex, question.multiSelect);
        if (!question.multiSelect && firstAnswer && !isLast) setIndex(index + 1);
    };
    const onConfirm = (): boolean => {
        if (nextUnanswered !== null) setIndex(nextUnanswered);
        else if (!submitDisabled) props.onSubmit();
        else return false;
        return true;
    };
    const cardRef = useQuestionKeyboard(props.canInteract && !props.isSubmitting, {
        onChoose: (optionIndex) => {
            if (optionIndex < options.length) onPressOption(optionIndex);
        },
        onMove: (step) => {
            if (options.length === 0) return;
            const from = markedOption ?? (step === 1 ? -1 : options.length);
            setMarked({ question: index, option: (from + step + options.length) % options.length });
        },
        onStepQuestion: (step) => setIndex(Math.max(0, Math.min(props.questions.length - 1, index + step))),
        onConfirm: (focusedOption) => {
            const option = focusedOption ?? markedOption;
            if (option === null || selected?.has(option) === true) return onConfirm();
            onPressOption(option);
            return true;
        },
        onDismiss: props.onDismiss,
    });

    const freeformInput = options.length === 0 || question.freeform ? (
        <View style={styles.freeform}>
            <TextInput
                key={index}
                testID={`ask-user-question.freeform:${index}`}
                style={styles.freeformInput}
                value={props.freeformAnswers.get(index) ?? ''}
                onTouchStart={(event) => event.stopPropagation()}
                onChangeText={(text) => props.onChangeFreeform(index, text)}
                placeholder={question.freeform?.placeholder ?? t('tools.askUserQuestion.otherPlaceholder')}
                placeholderTextColor={theme.colors.input.placeholder}
                editable={props.canInteract}
                multiline={question.freeform?.multiline === true}
                textAlignVertical={question.freeform?.multiline === true ? 'top' : 'center'}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={question.freeform?.multiline === true ? undefined : onConfirm}
            />
            {question.freeform?.description ? <Text style={styles.secondaryText}>{question.freeform.description}</Text> : null}
        </View>
    ) : null;

    return (
        <View ref={cardRef} testID="ask-user-question">
            <PromptCardLayout
                maxHeightPx={props.maxHeightPx}
                bodyTestID="ask-user-question.scroll-body"
                footer={(
                    <View style={styles.footer}>
                        {freeformInput}
                        {props.notice ? (
                            <Text testID="ask-user-question.submission-guidance" style={styles.secondaryText}>{props.notice}</Text>
                        ) : null}
                        {props.canInteract || props.isSubmitting ? (
                            <View style={styles.actions}>
                                <Pressable
                                    testID="ask-user-question.dismiss"
                                    accessibilityRole="button"
                                    accessibilityLabel={t('tools.askUserQuestion.dismiss')}
                                    onPress={props.onDismiss}
                                    disabled={props.isSubmitting}
                                    style={({ pressed }) => [styles.dismissButton, pressed && styles.pressed, props.isSubmitting && styles.disabled]}
                                >
                                    <Text style={styles.dismissText}>{t('tools.askUserQuestion.dismiss')}</Text>
                                </Pressable>
                                {nextUnanswered !== null ? (
                                    <Pressable
                                        testID="ask-user-question.continue"
                                        accessibilityRole="button"
                                        accessibilityLabel={t('common.next')}
                                        onPress={() => setIndex(nextUnanswered)}
                                        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                                    >
                                        <Text style={styles.primaryText}>{t('common.next')}</Text>
                                    </Pressable>
                                ) : (
                                    <Pressable
                                        testID="ask-user-question.submit"
                                        accessibilityRole="button"
                                        accessibilityLabel={t('tools.askUserQuestion.submit')}
                                        onPress={props.onSubmit}
                                        disabled={submitDisabled}
                                        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, submitDisabled && styles.disabled]}
                                    >
                                        {props.isSubmitting
                                            ? <ActivitySpinner size="small" color={theme.colors.surface.base} />
                                            : <Text style={styles.primaryText}>{t('tools.askUserQuestion.submit')}</Text>}
                                    </Pressable>
                                )}
                            </View>
                        ) : null}
                    </View>
                )}
            >
                <View style={styles.titleRow}>
                    <Text style={styles.title}>{question.question || question.header}</Text>
                    {props.questions.length > 1 ? (
                        <View style={styles.pager}>
                            <Pressable
                                testID="ask-user-question.previous"
                                accessibilityRole="button"
                                accessibilityLabel={t('common.previous')}
                                disabled={index === 0}
                                hitSlop={PAGER_HIT_SLOP}
                                onPress={() => setIndex(index - 1)}
                                style={({ pressed }) => [styles.pagerButton, pressed && styles.pressed, index === 0 && styles.disabled]}
                            >
                                <Icon name="caret-left" size={16} color={theme.colors.text.secondary} />
                            </Pressable>
                            <Text testID="ask-user-question.position" style={styles.pagerText}>
                                {t('agentInput.historyPosition', { index: index + 1, total: props.questions.length })}
                            </Text>
                            <Pressable
                                testID="ask-user-question.next"
                                accessibilityRole="button"
                                accessibilityLabel={t('common.next')}
                                disabled={isLast}
                                hitSlop={PAGER_HIT_SLOP}
                                onPress={() => setIndex(index + 1)}
                                style={({ pressed }) => [styles.pagerButton, pressed && styles.pressed, isLast && styles.disabled]}
                            >
                                <Icon name="caret-right" size={16} color={theme.colors.text.secondary} />
                            </Pressable>
                        </View>
                    ) : null}
                </View>
                {props.secondaryAction ? <View style={styles.secondaryAction}>{props.secondaryAction}</View> : null}
                <View style={styles.options}>
                    {options.map((option, optionIndex) => {
                        const isSelected = selected?.has(optionIndex) === true;
                        return (
                            <Pressable
                                key={optionIndex}
                                testID={`ask-user-question.option:${index}:${optionIndex}`}
                                accessibilityRole="button"
                                accessibilityLabel={option.label}
                                accessibilityHint={option.description || undefined}
                                accessibilityState={{ selected: isSelected }}
                                onPress={() => onPressOption(optionIndex)}
                                disabled={!props.canInteract}
                                style={({ pressed }) => [
                                    styles.option,
                                    (isSelected || pressed || markedOption === optionIndex) && styles.optionSelected,
                                    !props.canInteract && styles.disabled,
                                ]}
                            >
                                <Text style={[styles.optionNumber, option.description ? styles.optionNumberTop : null]}>{`${optionIndex + 1}.`}</Text>
                                <View style={styles.optionContent}>
                                    <Text style={styles.optionLabel}>{option.label}</Text>
                                    {option.description ? <Text style={styles.secondaryText}>{option.description}</Text> : null}
                                </View>
                                {question.multiSelect ? (
                                    <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
                                        {isSelected ? <Icon name="check" size={12} color={theme.colors.button.primary.tint} /> : null}
                                    </View>
                                ) : (
                                    <View style={styles.checkSlot}>
                                        {isSelected ? <Icon name="check" size={16} color={theme.colors.radio.active} /> : null}
                                    </View>
                                )}
                            </Pressable>
                        );
                    })}
                </View>
            </PromptCardLayout>
        </View>
    );
}

const PAGER_HIT_SLOP = { top: 8, bottom: 8, left: 4, right: 4 };

const styles = StyleSheet.create((theme) => ({
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        paddingLeft: 14,
        paddingRight: 8,
        paddingTop: 12,
        paddingBottom: 6,
    },
    title: {
        flex: 1,
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: theme.colors.text.primary,
    },
    pager: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: -4,
    },
    pagerButton: {
        width: 32,
        height: 28,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pagerText: {
        fontSize: 12,
        fontVariant: ['tabular-nums'],
        color: theme.colors.text.secondary,
    },
    secondaryAction: {
        paddingHorizontal: 12,
        paddingBottom: 6,
    },
    options: {
        paddingHorizontal: 6,
        paddingBottom: 4,
    },
    option: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 44,
        paddingHorizontal: 8,
        paddingVertical: 7,
        borderRadius: 10,
    },
    optionSelected: {
        backgroundColor: theme.colors.surface.pressedOverlay,
    },
    optionNumber: {
        minWidth: 18,
        fontSize: 14,
        lineHeight: 19,
        fontVariant: ['tabular-nums'],
        color: theme.colors.text.secondary,
    },
    // Beside the label rather than centered against its description.
    optionNumberTop: {
        alignSelf: 'flex-start',
    },
    optionContent: {
        flex: 1,
        minWidth: 0,
        gap: 1,
    },
    optionLabel: {
        fontSize: 14,
        lineHeight: 19,
        fontWeight: '500',
        color: theme.colors.text.primary,
    },
    checkSlot: {
        width: 18,
        alignItems: 'center',
    },
    checkbox: {
        width: 18,
        height: 18,
        borderRadius: 5,
        borderWidth: 1.5,
        borderColor: theme.colors.text.secondary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkboxSelected: {
        borderColor: theme.colors.radio.active,
        backgroundColor: theme.colors.radio.active,
    },
    secondaryText: {
        fontSize: 12,
        lineHeight: 16,
        color: theme.colors.text.secondary,
    },
    footer: {
        gap: 6,
        paddingHorizontal: 12,
        paddingTop: 4,
        paddingBottom: 8,
    },
    freeform: {
        gap: 4,
    },
    freeformInput: {
        minHeight: 40,
        maxHeight: 96,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderWidth: 1,
        borderColor: theme.colors.border.default,
        borderRadius: 10,
        fontSize: 14,
        color: theme.colors.text.primary,
        backgroundColor: theme.colors.surface.base,
    },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
    },
    dismissButton: {
        minHeight: 40,
        flexShrink: 1,
        justifyContent: 'center',
        paddingHorizontal: 8,
        borderRadius: 10,
    },
    dismissText: {
        fontSize: 13,
        color: theme.colors.text.secondary,
    },
    primaryButton: {
        minHeight: 40,
        minWidth: 88,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 16,
        borderRadius: 10,
        // The dark theme's primary button has this card's own color, so it would not show here.
        backgroundColor: theme.colors.text.primary,
    },
    primaryText: {
        fontSize: 13,
        fontWeight: '600',
        color: theme.colors.surface.base,
    },
    pressed: {
        opacity: 0.7,
    },
    disabled: {
        opacity: 0.45,
    },
}));
