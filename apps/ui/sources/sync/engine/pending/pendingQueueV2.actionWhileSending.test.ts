import { beforeEach, describe, expect, it } from 'vitest';

import { setActiveServerId, upsertServerProfile } from '@/sync/domains/server/serverProfiles';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { storage } from '@/sync/domains/state/storage';
import { createDeferred } from '@/dev/testkit';

import { enqueuePendingMessageV2, updatePendingRequestedActionV2 } from './pendingQueueV2';
import {
    buildSession,
    createPendingQueueEncryption,
    resetPendingQueueState,
    withExactPendingEnqueueAckIdentityForTest,
} from './pendingQueueV2.testHelpers';

const sessionId = 'action-while-sending';
const localId = 'action-while-sending-local';
const SEND = `POST /v2/sessions/${sessionId}/pending`;
const ACT = `PATCH /v2/sessions/${sessionId}/pending/${localId}/action`;

type Request = (path: string, init?: RequestInit) => Promise<Response>;

/** A server that only knows a message once its send arrives, and forgets it once the agent takes it. */
function createServer(options: { sendGate?: Promise<void>; dropSends?: number; agentTakesAtOnce?: boolean } = {}) {
    const calls: string[] = [];
    const sentActions: string[] = [];
    let dropsLeft = options.dropSends ?? 0;
    let stored = false;
    const request: Request = withExactPendingEnqueueAckIdentityForTest(async (path, init) => {
        calls.push(`${init?.method ?? 'GET'} ${path}`);
        if (init?.method === 'POST') {
            await options.sendGate;
            if (dropsLeft > 0) {
                dropsLeft -= 1;
                throw new Error('network down');
            }
            stored = options.agentTakesAtOnce !== true;
            const { requestedAction } = JSON.parse(String(init.body)) as { requestedAction: { kind: string } };
            sentActions.push(requestedAction.kind);
            return Response.json({ requestedAction });
        }
        return stored
            ? Response.json({ didUpdate: true })
            : Response.json({ error: 'not-found' }, { status: 404 });
    });
    return { calls, sentActions, request };
}

describe('choosing Send Now while the message is still being sent', () => {
    let outboxScope: ServerAccountScope;

    beforeEach(() => {
        resetPendingQueueState();
        const server = upsertServerProfile({ serverUrl: 'https://action-while-sending.example.test', name: 'Sending' });
        storage.getState().applySessions([{ ...buildSession({ sessionId }), encryptionMode: 'plain' }]);
        outboxScope = { serverId: server.id, accountId: 'account' };
        setActiveServerId(server.id, { scope: 'tab' });
        storage.getState().activateProfileScope(outboxScope);
    });

    const send = async (request: Request) => enqueuePendingMessageV2({
        sessionId, localId, text: 'please hurry', encryption: await createPendingQueueEncryption({ sessionId }),
        outboxScope, requestedAction: { v: 1, kind: 'enqueue' }, wireMode: 'pending_input_v1', request,
    });
    const sendNow = (request: Request) => updatePendingRequestedActionV2({
        sessionId, localId, requestedAction: { v: 1, kind: 'send_now' }, outboxScope, wireMode: 'pending_input_v1', request,
    });

    it('waits for the send in progress, then applies the action once', async () => {
        const gate = createDeferred<void>();
        const server = createServer({ sendGate: gate.promise });
        const sending = send(server.request);
        await expect.poll(() => server.calls).toEqual([SEND]);

        const acting = sendNow(server.request);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(server.calls).toEqual([SEND]);

        gate.resolve();
        await Promise.all([sending, acting]);
        expect(server.calls).toEqual([SEND, ACT]);
        expect(storage.getState().sessionPending[sessionId]?.messages).toMatchObject([{ localId, deliveryStatus: 'accepted' }]);
    });

    it('accepts that the agent already took the message when the send lands', async () => {
        const gate = createDeferred<void>();
        const server = createServer({ sendGate: gate.promise, agentTakesAtOnce: true });
        const sending = send(server.request);
        await expect.poll(() => server.calls).toEqual([SEND]);
        const acting = sendNow(server.request);
        gate.resolve();

        await expect(Promise.all([sending, acting])).resolves.toBeDefined();
        expect(server.calls).toEqual([SEND, ACT]);
    });

    it('still reports an unknown message that this device is not sending', async () => {
        await expect(sendNow(createServer().request)).rejects.toMatchObject({ code: 'not-found' });
    });

    it.each([false, true])('resends a lost message as Send Now, so the agent cannot take it as an ordinary one first (taken at once: %s)', async (agentTakesAtOnce) => {
        const server = createServer({ dropSends: 1, agentTakesAtOnce });
        await send(server.request);
        await sendNow(server.request);

        expect(server.calls).toEqual([SEND, ACT, SEND]);
        expect(server.sentActions).toEqual(['send_now']);
        expect(storage.getState().sessionPending[sessionId]?.messages).toMatchObject([{
            localId, deliveryStatus: 'accepted', requestedAction: { kind: 'send_now' },
        }]);
    });

    it('reports the failure and keeps the message queued while the server stays unreachable', async () => {
        const server = createServer({ dropSends: 2 });
        await send(server.request);

        await expect(sendNow(server.request)).rejects.toThrow();
        expect(storage.getState().sessionPending[sessionId]?.messages).toMatchObject([
            { localId, pendingOutboxOperation: 'enqueue', sendState: 'unconfirmed' },
        ]);
    });
});
