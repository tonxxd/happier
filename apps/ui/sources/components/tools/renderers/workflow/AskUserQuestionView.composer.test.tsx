import * as React from 'react';
import { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSessionFixture, makeToolCall, makeToolViewProps, renderScreen } from '@/dev/testkit';
import { storage } from '@/sync/domains/state/storage';
import { AppPaneProvider } from '@/components/appShell/panes/AppPaneProvider';
import { installWorkflowRendererCommonModuleMocks } from './workflowRendererTestHelpers';

const { sessionRPC } = vi.hoisted(() => ({ sessionRPC: vi.fn() }));

// Only the socket transport is replaced: permission dispatch and CLI ACK validation stay real.
vi.mock('@/sync/api/session/apiSocket', () => ({ apiSocket: { sessionRPC } }));

installWorkflowRendererCommonModuleMocks({ storage: (importOriginal) => importOriginal() });

const initialStorageState = storage.getState();

const PLACE = { header: 'Place', question: 'Where should it apply?', multiSelect: false, options: [{ label: 'Forms', description: 'Only forms' }, { label: 'Everywhere' }] };
const PARTS = { header: 'Parts', question: 'Which parts?', multiSelect: true, options: [{ label: 'Top' }, { label: 'Bottom' }] };
const NOTES = { header: 'Notes', question: 'What else?', multiSelect: false, options: [{ label: 'Nothing' }], freeform: {} };

async function renderQuestions(questions: readonly unknown[], props: Record<string, unknown>) {
    storage.getState().applySessions([createSessionFixture({
        id: 's1',
        metadata: null,
        agentState: {
            requests: { toolu_1: { tool: 'AskUserQuestion', kind: 'user_action', arguments: {}, createdAt: 1 } },
        },
    })]);
    const { AskUserQuestionView } = await import('./AskUserQuestionView');
    const tool = makeToolCall({
        name: 'AskUserQuestion',
        state: 'running',
        completedAt: null,
        permission: { id: 'toolu_1', status: 'pending' },
        input: { questions },
    });
    return renderScreen(
        <AppPaneProvider>
            <AskUserQuestionView {...makeToolViewProps(tool, { sessionId: 's1' })} {...props} />
        </AppPaneProvider>,
    );
}

describe('AskUserQuestionView above the message box', () => {
    beforeEach(() => {
        sessionRPC.mockReset();
        sessionRPC.mockResolvedValue({ ok: true });
        storage.setState(initialStorageState, true);
    });

    it('shows one question at a time and keeps earlier answers when stepping back', async () => {
        const screen = await renderQuestions([PLACE, PARTS, NOTES], { layout: 'composer' });

        expect(screen.getTextContent()).toContain('Where should it apply?');
        expect(screen.getTextContent()).not.toContain('Which parts?');
        expect(screen.findByTestId('ask-user-question.previous')?.props.disabled).toBe(true);
        expect(screen.findByTestId('ask-user-question.submit')).toBeNull();

        // A single choice moves on by itself.
        await screen.pressByTestIdAsync('ask-user-question.option:0:1');
        expect(screen.getTextContent()).toContain('Which parts?');
        expect(screen.getTextContent()).not.toContain('Where should it apply?');

        // Several choices can be made, so the question stays until the user moves on.
        await screen.pressByTestIdAsync('ask-user-question.option:1:0');
        await screen.pressByTestIdAsync('ask-user-question.option:1:1');
        expect(screen.getTextContent()).toContain('Which parts?');

        await screen.pressByTestIdAsync('ask-user-question.previous');
        expect(screen.findByTestId('ask-user-question.option:0:1')?.props.accessibilityState.selected).toBe(true);

        // The main button leads to the question that still needs an answer.
        await screen.pressByTestIdAsync('ask-user-question.continue');
        expect(screen.getTextContent()).toContain('What else?');
        expect(screen.findByTestId('ask-user-question.next')?.props.disabled).toBe(true);
        expect(screen.findByTestId('ask-user-question.submit')?.props.disabled).toBe(true);

        await act(async () => { screen.changeTextByTestId('ask-user-question.freeform:2', 'Ship it'); });
        await screen.pressByTestIdAsync('ask-user-question.submit');

        expect(sessionRPC).toHaveBeenCalledWith('s1', 'permission', {
            id: 'toolu_1',
            approved: true,
            answers: { 'Where should it apply?': 'Everywhere', 'Which parts?': 'Top, Bottom', 'What else?': 'Ship it' },
        }, expect.any(Object));
    });

    it('shows no arrows for a single question and can be dismissed', async () => {
        const screen = await renderQuestions([PLACE], { layout: 'composer' });

        expect(screen.findByTestId('ask-user-question.previous')).toBeNull();
        expect(screen.findByTestId('ask-user-question.next')).toBeNull();
        expect(screen.findByTestId('ask-user-question.submit')?.props.disabled).toBe(true);

        await screen.pressByTestIdAsync('ask-user-question.dismiss');
        expect(sessionRPC).toHaveBeenCalledWith('s1', 'permission', expect.objectContaining({ id: 'toolu_1', approved: false }), expect.any(Object));
    });

    it('leaves only the question in the chat while it is answered above the message box', async () => {
        const screen = await renderQuestions([PLACE, NOTES], { answeredInComposer: true });

        expect(screen.getTextContent()).toContain('Where should it apply?');
        expect(screen.getTextContent()).toContain('What else?');
        expect(screen.findByTestId('ask-user-question.option:0:0')).toBeNull();
        expect(screen.findByTestId('ask-user-question.submit')).toBeNull();
        expect(screen.findByTestId('ask-user-question.dismiss')).toBeNull();
    });

    it('shows the answers Claude keeps beside its result text', async () => {
        const { AskUserQuestionView } = await import('./AskUserQuestionView');
        const tool = makeToolCall({
            name: 'AskUserQuestion',
            state: 'completed',
            input: { questions: [PLACE] },
            result: JSON.stringify({
                content: 'User has answered your questions.',
                tool_use_result: { questions: [PLACE], answers: { 'Where should it apply?': 'Everywhere' } },
            }),
        });
        const screen = await renderScreen(
            <AppPaneProvider><AskUserQuestionView {...makeToolViewProps(tool, { sessionId: 's1' })} answeredInComposer /></AppPaneProvider>,
        );

        expect(screen.getTextContent()).toContain('Everywhere');
    });
});
