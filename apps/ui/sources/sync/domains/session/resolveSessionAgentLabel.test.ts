import { describe, expect, it, vi } from 'vitest';

vi.mock('@/text', () => ({ t: (key: string) => key }));

import { resolveSessionAgentLabel } from './resolveSessionAgentLabel';

const metadata = { acpConfiguredBackendV1: { v: 1, updatedAt: 1, backendId: 'my-agent', title: 'Old name' } };
const catalog = (title: string) => ({ v: 2, backends: [{ id: 'my-agent', title }] }) as any;

describe('resolveSessionAgentLabel', () => {
    it('uses the current name of a custom agent', () => {
        expect(resolveSessionAgentLabel({ agentId: 'customAcp', metadata, acpCatalogSettingsV1: catalog('New name') })).toBe('New name');
    });

    it('keeps the recorded name once the agent was removed', () => {
        expect(resolveSessionAgentLabel({ agentId: 'customAcp', metadata, acpCatalogSettingsV1: { v: 2, backends: [] } })).toBe('Old name');
    });

    it('names built-in agents and unidentified custom ones from the registry', () => {
        expect(resolveSessionAgentLabel({ agentId: 'codex', metadata, acpCatalogSettingsV1: catalog('New name') })).toBe('agentInput.agent.codex');
        expect(resolveSessionAgentLabel({ agentId: 'customAcp', metadata: {}, acpCatalogSettingsV1: null })).toBe('agentInput.agent.customAcp');
    });
});
