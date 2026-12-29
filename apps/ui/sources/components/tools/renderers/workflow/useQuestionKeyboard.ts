import * as React from 'react';
import { Platform } from 'react-native';

import { ESCAPE_LAYER_PRIORITIES, getMaxEscapeKeyBlockerPriority, useEscapeLayer } from '@/keyboard/escape';

/** What a key means for the question on screen. */
export type QuestionKeyboardHandlers = Readonly<{
    onChoose: (optionIndex: number) => void;
    onMove: (step: 1 | -1) => void;
    onStepQuestion: (step: 1 | -1) => void;
    /** Confirms the focused option, or else the marked one. Returns whether there was anything to confirm. */
    onConfirm: (focusedOption: number | null) => boolean;
    onDismiss: () => void;
}>;

const COMPOSER_INPUT_SELECTOR = '[data-testid="session-composer-input"]';
const OPTION_SELECTOR = '[data-testid^="ask-user-question.option:"]';
const mountedCards = new Set<HTMLElement>();

function isPainted(element: HTMLElement): boolean {
    return element.isConnected && element.getClientRects().length > 0;
}

/** The message box belonging to this card's own session: the first one sharing an ancestor with it. */
function findComposerInput(card: HTMLElement): Element | null {
    for (let node = card.parentElement; node; node = node.parentElement) {
        const input = node.querySelector(COMPOSER_INPUT_SELECTOR);
        if (input) return input;
    }
    return null;
}

/**
 * Whether a key pressed on `target` is meant for this card. It is when the card itself has focus, when
 * nothing does and this is the only question on screen, and when the session's own message box is still
 * empty. A message being written, a typed answer and every other control keep their keys.
 */
function ownsKey(card: HTMLElement | null, target: EventTarget | null): card is HTMLElement {
    if (!card || !isPainted(card) || !(target instanceof Element)) return false;
    // A menu or dialog above the session has the keyboard.
    if (getMaxEscapeKeyBlockerPriority() > ESCAPE_LAYER_PRIORITIES.overlay) return false;
    if (card.contains(target)) return target.closest('input, textarea') === null;
    if (target === document.body || target === document.documentElement) {
        return [...mountedCards].filter(isPainted).length === 1;
    }
    return target === findComposerInput(card) && (target as HTMLTextAreaElement).value === '';
}

/** Runs the key and returns whether it was used. */
function runKey(event: KeyboardEvent, card: HTMLElement, handlers: QuestionKeyboardHandlers): boolean {
    if (/^[1-9]$/.test(event.key)) {
        handlers.onChoose(Number(event.key) - 1);
        return true;
    }
    switch (event.key) {
        case 'ArrowUp':
        case 'ArrowDown':
            handlers.onMove(event.key === 'ArrowDown' ? 1 : -1);
            return true;
        case 'ArrowLeft':
        case 'ArrowRight':
            handlers.onStepQuestion(event.key === 'ArrowRight' ? 1 : -1);
            return true;
        case 'Enter': {
            const target = event.target as Element;
            if (!card.contains(target)) return handlers.onConfirm(null);
            // A clicked option keeps focus, and Enter must not press it again. Every other button in the
            // card does its own thing.
            const option = target.closest(OPTION_SELECTOR)?.getAttribute('data-testid')?.split(':').at(-1);
            return option !== undefined && handlers.onConfirm(Number(option));
        }
        default:
            return false;
    }
}

/**
 * Answers the question above the message box from a computer keyboard: numbers choose, up and down mark an
 * option, left and right change question, Enter confirms and Escape dismisses.
 */
export function useQuestionKeyboard(enabled: boolean, handlers: QuestionKeyboardHandlers): React.RefObject<any> {
    const cardRef = React.useRef<HTMLElement | null>(null);
    const handlersRef = React.useRef(handlers);
    handlersRef.current = handlers;
    const active = enabled && Platform.OS === 'web' && typeof document !== 'undefined';

    React.useEffect(() => {
        const card = cardRef.current;
        if (!active || !card) return;
        mountedCards.add(card);
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || event.repeat) return;
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (!ownsKey(card, event.target) || !runKey(event, card, handlersRef.current)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        // Before the message box and the chat, which would type the number or scroll.
        window.addEventListener('keydown', onKeyDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            mountedCards.delete(card);
        };
    }, [active]);

    useEscapeLayer({
        priority: ESCAPE_LAYER_PRIORITIES.question,
        enabled: active,
        allowEditableTarget: true,
        onEscape: (event) => {
            if (!ownsKey(cardRef.current, (event as KeyboardEvent).target)) return false;
            handlersRef.current.onDismiss();
        },
    });

    return cardRef;
}
