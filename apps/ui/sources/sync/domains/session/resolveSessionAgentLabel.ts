import { readAcpConfiguredBackendV1FromMetadata, type AcpCatalogSettingsV1 } from '@happier-dev/protocol';

import { getAgentCore, type AgentId } from '@/agents/catalog/catalog';
import { t } from '@/text';

/**
 * The name of the agent a session runs on. A custom ACP agent goes by the name the user gave it:
 * the current one while it still exists, otherwise the one recorded when the session started.
 */
export function resolveSessionAgentLabel(params: Readonly<{
    agentId: AgentId;
    metadata: unknown;
    acpCatalogSettingsV1: AcpCatalogSettingsV1 | null | undefined;
}>): string {
    const recorded = params.agentId === 'customAcp' ? readAcpConfiguredBackendV1FromMetadata(params.metadata) : null;
    if (!recorded) return t(getAgentCore(params.agentId).displayNameKey);
    const current = params.acpCatalogSettingsV1?.backends?.find((backend) => backend.id === recorded.backendId);
    return current?.title || recorded.title;
}
