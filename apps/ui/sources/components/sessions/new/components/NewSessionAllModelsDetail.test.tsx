import * as React from 'react';
import { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installNewSessionComponentsCommonModuleMocks } from './newSessionComponentsTestHelpers';
import type { ResolvedBackendCatalogEntry } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import type { AgentId } from '@/agents/catalog/catalog';
import type { NewSessionModelRoute } from '@/components/sessions/new/modules/newSessionModelRoutes';
import { renderScreen } from '@/dev/testkit';
import { createReactNativeWebMock } from '@/dev/testkit/mocks/reactNative';
import { createTextModuleMock } from '@/dev/testkit/mocks/text';
import { createUnistylesMock } from '@/dev/testkit/mocks/unistyles';
import type { ModelOption } from '@/sync/domains/models/modelOptions';
import { settingsParse } from '@/sync/domains/settings/settings';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

installNewSessionComponentsCommonModuleMocks({
    reactNative: () => createReactNativeWebMock(),
    text: () => createTextModuleMock({ translate: (key) => key }),
    unistyles: () => createUnistylesMock(),
});

vi.mock('@/agents/registry/AgentIcon', () => ({ AgentIcon: 'AgentIcon' }));

type Probe = Readonly<{ models: readonly ModelOption[] | null; phase?: 'idle' | 'loading'; error?: boolean; refreshedAt?: number }>;
const probes = vi.hoisted(() => ({ byProfileId: {} as Record<string, unknown> }));
const GENERIC: readonly ModelOption[] = [
    { value: 'default', label: 'Default', description: '' },
    { value: 'generic', label: 'Generic', description: '' },
];
const probeStates = new Map<unknown, unknown>();

// The probe reads models from the daemon over the network.
vi.mock('@/components/sessions/new/hooks/screenModel/useNewSessionPreflightModelsState', () => ({
    useNewSessionPreflightModelsState: ({ profileId, selectedMachineId }: { profileId: string | null; selectedMachineId: string }) => {
        const source = (probes.byProfileId[`${profileId}@${selectedMachineId}`] ?? probes.byProfileId[String(profileId)]) as Probe;
        if (!probeStates.has(source)) {
            probeStates.set(source, {
                modelOptions: source.models ?? GENERIC,
                preflightModels: source.models ? { availableModels: [], supportsFreeform: false } : null,
                probe: { phase: source.phase ?? 'idle', error: source.error ?? false, refreshedAt: source.refreshedAt ?? null },
            });
        }
        return probeStates.get(source);
    },
}));

function route(agentId: AgentId, profileId: string | null): NewSessionModelRoute {
    const entry: ResolvedBackendCatalogEntry = {
        target: { kind: 'builtInAgent', agentId },
        targetKey: `agent:${agentId}`,
        family: 'builtInAgent',
        providerAgentId: agentId,
        builtInAgentId: agentId,
        iconAgentId: agentId,
        title: agentId,
        subtitle: agentId,
    };
    return { key: `${entry.targetKey}\x1f${profileId ?? ''}`, entry, profileId, description: `${agentId} ${profileId ?? ''}` };
}

const routes = [route('claude', null), route('codex', 'work'), route('codex', 'open')];

async function renderDetail(onSelectModel = vi.fn(), otherMachineIds: readonly string[] = []) {
    const { NewSessionAllModelsDetail } = await import('./NewSessionAllModelsDetail');
    const screen = await renderScreen(
        <NewSessionAllModelsDetail
            routes={routes}
            selectedBackendTargetKey="agent:claude"
            selectedProfileId={null}
            selectedModelId="opus"
            selectedConfigOverrides={{}}
            selectedMachineId="machine"
            otherMachineIds={otherMachineIds}
            capabilityServerId="server"
            cwd={null}
            settings={settingsParse({})}
            connectedServicesByRouteKey={{}}
            refreshProbe={null}
            onSelectModel={onSelectModel}
        />,
    );
    const has = (index: number, modelId: string) => (
        screen.findByTestId(`new-session-model-option:${routes[index]!.key}\x1f${modelId}`) !== null
    );
    return { screen, has };
}

describe('NewSessionAllModelsDetail', () => {
    beforeEach(() => {
        probeStates.clear();
        probes.byProfileId = {
            null: { models: [{ value: 'default', label: 'Default', description: '' }, { value: 'opus', label: 'Opus', description: '' }] },
            work: { models: [{ value: 'gpt', label: 'GPT', description: '' }] },
            open: { models: [{ value: 'gpt', label: 'GPT', description: '' }, { value: 'qwen', label: 'Qwen', description: '' }] },
        };
    });

    afterEach(() => { vi.useRealTimers(); });

    it('lists the models of every route together and reports which route a choice belongs to', async () => {
        const onSelectModel = vi.fn();
        const { screen, has } = await renderDetail(onSelectModel);
        expect([has(0, 'opus'), has(0, 'default'), has(1, 'gpt'), has(2, 'gpt'), has(2, 'qwen')])
            .toEqual([true, false, true, true, true]);

        await screen.pressByTestIdAsync(`new-session-model-option:${routes[2]!.key}\x1fgpt`);
        expect(onSelectModel).toHaveBeenCalledWith(routes[2], 'gpt', {});
    });

    it('never advertises the generic catalog under a profile, and offers the default only once its probe failed', async () => {
        probes.byProfileId.work = { models: null, phase: 'idle' };
        probes.byProfileId.open = { models: null, error: true };
        const { has } = await renderDetail();
        expect([has(1, 'generic'), has(1, 'default')]).toEqual([false, false]);
        expect([has(2, 'generic'), has(2, 'default')]).toEqual([false, true]);
    });

    it('lists what another computer reports when the selected one cannot read a route\'s models', async () => {
        // The daemon answers a failed read with its generic list and no successful read time.
        probes.byProfileId['open@machine'] = { models: GENERIC, error: true };
        probes.byProfileId['work@machine'] = { models: [{ value: 'gpt-last-good', label: 'GPT', description: '' }], error: true, refreshedAt: 1 };
        const alone = await renderDetail();
        expect([alone.has(2, 'generic'), alone.has(2, 'default')]).toEqual([false, true]);

        const { has } = await renderDetail(vi.fn(), ['offline-setup', 'server']);
        expect([has(2, 'generic'), has(2, 'default'), has(2, 'qwen')]).toEqual([false, false, true]);
        expect([has(1, 'gpt-last-good'), has(1, 'gpt')]).toEqual([true, false]);
    });

    it('also asks another computer when the selected one is slow, and leaves a quick answer alone', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        probes.byProfileId['null@machine'] = { models: null, phase: 'loading' };
        probes.byProfileId['null@server'] = { models: [{ value: 'opus-next', label: 'Opus next', description: '' }], refreshedAt: 1 };
        probes.byProfileId['work@machine'] = { models: [{ value: 'gpt', label: 'GPT', description: '' }], refreshedAt: 1 };
        probes.byProfileId['work@server'] = { models: [{ value: 'gpt-elsewhere', label: 'GPT', description: '' }], refreshedAt: 1 };
        const { has } = await renderDetail(vi.fn(), ['server']);
        expect([has(0, 'generic'), has(0, 'opus-next')]).toEqual([true, false]);

        await act(async () => { await vi.advanceTimersByTimeAsync(2_100); });
        expect([has(0, 'generic'), has(0, 'opus-next')]).toEqual([false, true]);
        expect([has(1, 'gpt'), has(1, 'gpt-elsewhere')]).toEqual([true, false]);
    });
});
