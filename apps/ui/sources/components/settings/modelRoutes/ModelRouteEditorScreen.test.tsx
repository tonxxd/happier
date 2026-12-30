import * as React from 'react';
import { act } from 'react-test-renderer';
import type { ModelRoutesSettingsV1 } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { createRpcCallError } from '@happier-dev/protocol/rpcErrors';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMachineFixture, renderScreen } from '@/dev/testkit';
import { createDraftAcpBackend } from '@/components/settings/acpCatalog/createDraftAcpBackend';
import { installAcpCatalogSettingsCommonModuleMocks } from '@/components/settings/acpCatalog/acpCatalogSettingsTestHelpers';

const state = vi.hoisted(() => ({
    routes: { v: 1, routes: [] } as ModelRoutesSettingsV1,
    backendId: 'agent-a',
    save: vi.fn<(settings: ModelRoutesSettingsV1) => void>(),
    push: vi.fn(),
    alert: vi.fn(),
    beforeRemove: [] as Array<(event: { preventDefault: () => void; data: { action: unknown } }) => void>,
    machineRpc: vi.fn<(request: Record<string, unknown>) => Promise<unknown>>(),
}));

vi.mock('react-native-reanimated', async () => (await import('@/dev/testkit/mocks/reanimated')).createReanimatedModuleMock());
vi.mock('react-native-gesture-handler', async () => (await import('@/dev/testkit/mocks/gestureHandler')).createGestureHandlerMock());
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args) }));
vi.mock('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc', () => ({
    machineRpcWithServerScope: (request: Record<string, unknown>) => state.machineRpc(request),
}));

const catalog = { v: 2, backends: [{ ...createDraftAcpBackend(), id: 'agent-a', name: 'agent-a', title: 'Agent A', command: 'agent-a' }] };

installAcpCatalogSettingsCommonModuleMocks({
    router: async () => {
        const { createExpoRouterMock } = await import('@/dev/testkit/mocks/router');
        return createExpoRouterMock({
            params: () => ({ backendId: state.backendId }),
            router: { push: state.push },
            navigation: {
                isFocused: () => true,
                dispatch: vi.fn(),
                addListener: (event: string, handler: (typeof state.beforeRemove)[number]) => {
                    if (event === 'beforeRemove') state.beforeRemove.push(handler);
                    return () => {
                        state.beforeRemove = state.beforeRemove.filter((entry) => entry !== handler);
                    };
                },
            },
        }).module;
    },
    text: async () => {
        const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
        return createTextModuleMock({ translate: (key, params) => (params ? `${key} ${Object.values(params).join(' ')}` : key) });
    },
    modal: async () => {
        const { createModalModuleMock } = await import('@/dev/testkit/mocks/modal');
        return createModalModuleMock({ spies: { alert: state.alert } }).module;
    },
    storage: async () => {
        const { createStorageModuleStub } = await import('@/dev/testkit/mocks/storage');
        const read = (key: string) => (key === 'acpCatalogSettingsV1' ? catalog : key === 'modelRoutesV1' ? state.routes : []);
        return createStorageModuleStub({
            useSetting: read,
            useSettingMutable: (key: string) => [read(key), key === 'modelRoutesV1' ? state.save : vi.fn()],
            useAllMachines: () => [
                createMachineFixture({ id: 'online', active: true, activeAt: Date.now() }),
                createMachineFixture({ id: 'offline', active: false, activeAt: 1 }),
            ],
        });
    },
});

const provider = (id: string) => ({
    id, name: `Provider ${id}`, baseUrl: `https://${id}.example/v1`, model: `model-${id}`,
    apiKey: { t: 'savedSecret' as const, secretId: `secret-${id}` }, replyTimeoutMs: 12_000, enabled: true,
});
const rowId = (id: string) => `settings.modelRoute.provider.${id}`;

async function openEditor() {
    const { ModelRouteEditorScreen } = await import('./ModelRouteEditorScreen');
    const screen = await renderScreen(React.createElement(ModelRouteEditorScreen));
    const runAction = async (id: string, actionId: string) => {
        const menu = screen.root.findAll((node) => node.props.overflowTriggerTestID === `${rowId(id)}.actions` && Array.isArray(node.props.actions))[0];
        const action = (menu?.props.actions as Array<{ id: string; onPress: () => void }>).find((entry) => entry.id === actionId);
        await act(async () => action?.onPress());
    };
    return { screen, runAction };
}

describe('ModelRouteEditorScreen', () => {
    beforeEach(() => {
        state.routes = {
            v: 1,
            routes: [{ backendId: 'agent-a', providers: [provider('a'), provider('b')] }, { backendId: 'agent-b', providers: [provider('c')] }],
        };
        state.backendId = 'agent-a';
        state.beforeRemove = [];
        for (const spy of [state.save, state.push, state.alert, state.machineRpc]) spy.mockReset();
    });

    it('saves a new order and leaves other agents alone', async () => {
        const { screen, runAction } = await openEditor();
        await runAction('a', 'move-down');
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save).toHaveBeenCalledWith({
            v: 1,
            routes: [{ backendId: 'agent-a', providers: [provider('b'), provider('a')] }, { backendId: 'agent-b', providers: [provider('c')] }],
        });
    });

    it('drops the route when its last provider is removed', async () => {
        const { screen, runAction } = await openEditor();
        await runAction('a', 'remove');
        await runAction('b', 'remove');
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save).toHaveBeenCalledWith({ v: 1, routes: [{ backendId: 'agent-b', providers: [provider('c')] }] });
    });

    it('does not save a provider that is not complete', async () => {
        const { screen } = await openEditor();
        await screen.pressByTestIdAsync('settings.modelRoute.add');
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save).not.toHaveBeenCalled();
        expect(state.alert).toHaveBeenCalledTimes(1);
    });

    it('saves an edited wait time in milliseconds', async () => {
        const { screen } = await openEditor();
        await screen.pressByTestIdAsync(rowId('a'));
        await act(async () => screen.changeTextByTestId(`${rowId('a')}.waitSeconds`, '7,5'));
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save.mock.lastCall?.[0].routes[0].providers[0]).toEqual({ ...provider('a'), replyTimeoutMs: 7500 });
    });

    it.each([
        ['an answer', async () => ({ ok: true, durationMs: 2740 }), 'settingsModelRoutes.testAnswered 2.7'],
        ['an error status', async () => ({ ok: false, reason: 'http_error', status: 503, durationMs: 90 }), 'settingsModelRoutes.testHttpError 503'],
        ['a service without this feature', async () => { throw createRpcCallError({ error: 'Method not found', errorCode: 'RPC_METHOD_NOT_FOUND' }); }, 'settingsModelRoutes.testServiceTooOld'],
        ['no answer from the computer', async () => { throw new Error('timeout'); }, 'settingsModelRoutes.testComputerUnavailable'],
    ])('tests the provider from an online computer and shows %s', async (_name, respond, expected) => {
        state.machineRpc.mockImplementation(respond);
        const { screen } = await openEditor();
        await screen.pressByTestIdAsync(rowId('b'));
        expect(screen.findByTestId(`${rowId('b')}.test.offline`)).toBeNull();
        await screen.pressByTestIdAsync(`${rowId('b')}.test.online`);
        expect(state.machineRpc).toHaveBeenCalledWith(expect.objectContaining({
            machineId: 'online', method: RPC_METHODS.DAEMON_MODEL_ROUTES_TEST_PROVIDER, payload: { provider: provider('b') },
        }));
        const row = screen.root.findAll((node) => node.props.testID === `${rowId('b')}.test.online` && node.props.subtitle)[0];
        expect(row?.props.subtitle).toBe(expected);
    });

    it('asks before leaving with an unsaved order, and not without one', async () => {
        const { runAction } = await openEditor();
        const leave = async () => {
            const preventDefault = vi.fn();
            await act(async () => state.beforeRemove.at(-1)?.({ preventDefault, data: { action: { type: 'GO_BACK' } } }));
            return preventDefault.mock.calls.length;
        };
        expect(await leave()).toBe(0);
        await runAction('b', 'move-up');
        expect(await leave()).toBe(1);
        expect(state.alert).toHaveBeenCalledTimes(1);
    });

    it('saves the program for new chats and its context size, and keeps them when the providers change', async () => {
        const { screen } = await openEditor();
        expect(screen.findByTestId('settings.modelRoute.contextWindow')).toBeNull();
        await screen.pressByTestIdAsync('settings.modelRoute.runWith.opencode');
        await act(async () => screen.changeTextByTestId('settings.modelRoute.contextWindow', '200000'));
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        const saved = state.save.mock.lastCall?.[0];
        if (!saved) throw new Error('nothing was saved');
        expect(saved.routes[0]).toEqual({
            backendId: 'agent-a', providers: [provider('a'), provider('b')], harness: 'opencode', contextWindow: 200_000,
        });
        expect(saved.routes[1]).toEqual({ backendId: 'agent-b', providers: [provider('c')] });

        state.routes = saved;
        const reopened = await openEditor();
        await reopened.runAction('a', 'remove');
        await reopened.screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save.mock.lastCall?.[0].routes[0]).toEqual({
            backendId: 'agent-a', providers: [provider('b')], harness: 'opencode', contextWindow: 200_000,
        });
    });

    it('does not save a context size that is not a number', async () => {
        const { screen } = await openEditor();
        await screen.pressByTestIdAsync('settings.modelRoute.runWith.opencode');
        await act(async () => screen.changeTextByTestId('settings.modelRoute.contextWindow', 'big'));
        await screen.pressByTestIdAsync('settings.modelRoute.save');
        expect(state.save).not.toHaveBeenCalled();
        expect(state.alert).toHaveBeenCalledTimes(1);
    });

    it('says when the agent is gone', async () => {
        state.backendId = 'deleted';
        const { screen } = await openEditor();
        expect(screen.findByTestId('settings.modelRoute.missing')).not.toBeNull();
        expect(screen.findByTestId('settings.modelRoute.save')).toBeNull();
    });
});

describe('ModelRoutesScreen', () => {
    it('shows each agent with its enabled providers in order and opens its editor', async () => {
        state.routes = { v: 1, routes: [{ backendId: 'agent-a', providers: [provider('a'), { ...provider('x'), enabled: false }, provider('b')] }] };
        const { ModelRoutesScreen } = await import('./ModelRoutesScreen');
        const screen = await renderScreen(React.createElement(ModelRoutesScreen));
        const row = screen.root.findAll((node) => node.props.testID === 'settings.modelRoutes.agent.agent-a' && node.props.subtitle)[0];
        expect(row?.props.subtitle).toBe('Provider a → Provider b');
        await screen.pressByTestIdAsync('settings.modelRoutes.agent.agent-a');
        expect(state.push).toHaveBeenCalledWith('/settings/model-route?backendId=agent-a');
    });
});
