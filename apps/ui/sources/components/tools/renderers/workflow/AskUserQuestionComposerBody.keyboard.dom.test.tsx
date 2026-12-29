/** @vitest-environment jsdom */
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerEscapeKeyBlocker, ESCAPE_LAYER_PRIORITIES } from '@/keyboard/escape';

vi.mock('react-native', async () => vi.importActual('react-native-web'));
vi.mock('react-native-reanimated', async () => {
    const { createReanimatedModuleMock } = await import('@/dev/testkit/mocks/reanimated');
    const { View, Text, ScrollView } = await import('react-native');
    const mock = createReanimatedModuleMock();
    return { ...mock, default: { ...mock.default, View, Text, ScrollView }, View, Text, ScrollView };
});
vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { AskUserQuestionComposerBody } = await import('./AskUserQuestionComposerBody');

const PLACE = { header: 'Place', question: 'Where?', multiSelect: false, options: [{ label: 'Forms' }, { label: 'Everywhere' }] };
const PARTS = { header: 'Parts', question: 'Which parts?', multiSelect: true, options: [{ label: 'Top' }, { label: 'Bottom' }], freeform: {} };

const onSubmit = vi.fn();
const onDismiss = vi.fn();

/** One session: its question card, and its message box. */
function Session(props: Readonly<{ name: string; withQuestion?: boolean }>) {
    const [selections, setSelections] = React.useState<ReadonlyMap<number, ReadonlySet<number>>>(new Map());
    const [freeform, setFreeform] = React.useState<ReadonlyMap<number, string>>(new Map());
    const questions = [PLACE, PARTS];
    const answered = questions.map((_, index) => (selections.get(index)?.size ?? 0) > 0 || Boolean(freeform.get(index)));
    return (
        <div id={props.name}>
            {props.withQuestion === false ? null : (
                <AskUserQuestionComposerBody
                    questions={questions}
                    answered={answered}
                    selections={selections}
                    freeformAnswers={freeform}
                    canInteract
                    canSubmit={answered.every(Boolean)}
                    isSubmitting={false}
                    notice={null}
                    onToggleOption={(question, option, multiSelect) => setSelections((current) => {
                        const chosen = new Set(multiSelect ? current.get(question) : []);
                        if (!chosen.delete(option)) chosen.add(option);
                        return new Map(current).set(question, chosen);
                    })}
                    onChangeFreeform={(question, text) => setFreeform((current) => new Map(current).set(question, text))}
                    onSubmit={onSubmit}
                    onDismiss={onDismiss}
                />
            )}
            <textarea data-testid="session-composer-input" />
            <button type="button">Other</button>
        </div>
    );
}

describe('answering a question from the keyboard', () => {
    let container: HTMLElement;
    let root: Root;

    beforeEach(() => {
        onSubmit.mockReset();
        onDismiss.mockReset();
        // jsdom has no layout engine; a hidden subtree is the one thing the browser would report as unpainted.
        vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function rects(this: HTMLElement) {
            return (this.closest('[hidden]') ? [] : [new DOMRect(0, 0, 10, 10)]) as unknown as DOMRectList;
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        vi.restoreAllMocks();
    });

    const render = (node: React.ReactNode) => act(async () => root.render(node));
    const find = (selector: string) => {
        const element = container.querySelector<HTMLElement>(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        return element;
    };
    const text = () => container.textContent ?? '';
    async function press(key: string, target: HTMLElement = document.body, init: KeyboardEventInit = {}) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
        await act(async () => { target.dispatchEvent(event); });
        return event.defaultPrevented;
    }

    it('answers every question without the mouse', async () => {
        await render(<Session name="a" />);

        await press('2');
        expect(text()).toContain('Which parts?');

        await press('ArrowDown');
        await press('ArrowDown');
        await press('Enter');
        expect(onSubmit).not.toHaveBeenCalled();
        // The chosen option stays marked, so Enter now sends the answers.
        await press('Enter');
        expect(onSubmit).toHaveBeenCalledTimes(1);

        await press('ArrowLeft');
        expect(text()).toContain('Where?');
        await press('ArrowRight');
        expect(text()).toContain('Which parts?');
        await press('Escape');
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('sends with Enter after the last option was clicked', async () => {
        await render(<Session name="a" />);
        await press('1');
        await press('2');

        const clicked = find('[data-testid="ask-user-question.option:1:1"]');
        await press('Enter', clicked);
        expect(onSubmit).toHaveBeenCalledTimes(1);

        // Other buttons in the card keep Enter for themselves.
        expect(await press('Enter', find('[data-testid="ask-user-question.dismiss"]'))).toBe(false);
        expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    it('answers from the empty message box, and leaves a message being written alone', async () => {
        await render(<Session name="a" />);
        const box = find('textarea') as HTMLTextAreaElement;

        box.value = 'Use version ';
        for (const key of ['1', 'ArrowLeft', 'Enter', 'Escape']) expect(await press(key, box)).toBe(false);
        expect(text()).toContain('Where?');
        expect(onDismiss).not.toHaveBeenCalled();

        box.value = '';
        expect(await press('a', box)).toBe(false);
        expect(await press('1', box)).toBe(true);
        expect(text()).toContain('Which parts?');
    });

    it('leaves a written answer, shortcuts and other controls alone', async () => {
        await render(<Session name="a" />);
        await press('1');

        const answer = find('[data-testid="ask-user-question.freeform:1"]');
        expect(await press('1', answer)).toBe(false);
        expect(await press('1', document.body, { metaKey: true })).toBe(false);
        expect(await press('1', document.body, { isComposing: true })).toBe(false);
        expect(await press('Enter', find('button'))).toBe(false);

        const closeMenu = registerEscapeKeyBlocker(ESCAPE_LAYER_PRIORITIES.popover);
        try {
            expect(await press('1')).toBe(false);
        } finally {
            closeMenu();
        }
        expect(text()).toContain('Which parts?');
    });

    it('never answers a question the user cannot see, or one in another open session', async () => {
        await render(<div hidden><Session name="hidden" /></div>);
        expect(await press('1')).toBe(false);

        await render(<><Session name="asking" /><Session name="writing" withQuestion={false} /></>);
        expect(await press('1', find('#writing textarea'))).toBe(false);
        expect(await press('1', find('#asking textarea'))).toBe(true);

        await render(<><Session name="asking" /><Session name="also-asking" /></>);
        expect(await press('1')).toBe(false);
    });
});
