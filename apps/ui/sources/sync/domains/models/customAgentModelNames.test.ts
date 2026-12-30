import { beforeEach, describe, expect, it } from 'vitest';

import { resetCustomAgentModelNamesForTests } from './customAgentModelNames';
import { buildDynamicModelProbeCacheKey } from './dynamicModelProbeCacheKey';
import { writeDynamicModelProbeCacheSuccess, writeDynamicModelProbeCacheTransientSuccess } from './dynamicModelProbeCache';
import { getModelOptionsForSession, resolveUnlistedModelLabel } from './modelOptions';

const MODEL_ID = '["some-host","deepseek-v9.1-flash"]';

function receiveModelList(targetKey: string, name: string, cwd = '/first'): void {
    writeDynamicModelProbeCacheSuccess(
        buildDynamicModelProbeCacheKey({ machineId: 'm1', targetKey, serverId: null, cwd })!,
        { availableModels: [{ id: MODEL_ID, name }], supportsFreeform: false },
    );
}

describe('custom agent model names', () => {
    beforeEach(() => resetCustomAgentModelNamesForTests());

    it('reads a name from a provider and model pair before any list has arrived', () => {
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('DeepSeek V9.1 Flash');
        expect(resolveUnlistedModelLabel('customAcp', '["host","org/some_model"]')).toBe('Some Model');
        for (const unreadable of ['my-model', '[broken', '[]', '[1]', '']) {
            expect(resolveUnlistedModelLabel('customAcp', unreadable)).toBe(unreadable);
        }
        expect(resolveUnlistedModelLabel('opencode', MODEL_ID)).toBe(MODEL_ID);
    });

    it('shows the last name the agent gave the model wherever its list has not arrived yet', () => {
        receiveModelList('acpBackend:mine', 'My Flash');
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('My Flash');
        expect(getModelOptionsForSession('customAcp', null, { selectedModelId: MODEL_ID })
            .find((option) => option.value === MODEL_ID)?.label).toBe('My Flash');

        receiveModelList('acpBackend:mine', 'Renamed Flash', '/second');
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('Renamed Flash');
    });

    it('learns from a list that may not be saved, but not from a stand-in list', () => {
        const key = buildDynamicModelProbeCacheKey({ machineId: 'm1', targetKey: 'acpBackend:mine', serverId: null })!;
        const list = (name: string) => ({ availableModels: [{ id: MODEL_ID, name }], supportsFreeform: false });
        writeDynamicModelProbeCacheTransientSuccess(key, list('Stand-in'), Date.now(), true);
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('DeepSeek V9.1 Flash');
        writeDynamicModelProbeCacheTransientSuccess(key, list('My Flash'));
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('My Flash');
    });

    it('does not learn from built-in agents, or lose a name to a list that only repeats the id', () => {
        receiveModelList('agent:opencode', 'Other name');
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('DeepSeek V9.1 Flash');
        receiveModelList('acpBackend:mine', 'My Flash');
        receiveModelList('acpBackend:mine', MODEL_ID, '/second');
        expect(resolveUnlistedModelLabel('customAcp', MODEL_ID)).toBe('My Flash');
    });
});
