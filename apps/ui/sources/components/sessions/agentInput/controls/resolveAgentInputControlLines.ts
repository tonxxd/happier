import type { AgentInputActionBarLayout } from '@/components/sessions/agentInput/layout/actionBarLogic';

import { AGENT_INPUT_CONTROL_REGISTRY, findAgentInputControlDescriptor } from './agentInputControlRegistry';
import type { AgentInputControlId, AgentInputResolvedControlLines } from './agentInputControlTypes';

/** Controls the collapsed composer keeps visible, in display order. */
const COLLAPSED_INLINE_CONTROL_IDS: readonly AgentInputControlId[] = ['actionMenu', 'engine'];

/** The menu leads with adding files, then where to run (the one choice the model picker does not make), then the goal. */
const COLLAPSED_LEADING_MENU_CONTROL_IDS: readonly AgentInputControlId[] = ['attachments', 'machine', 'path', 'goal'];

/**
 * Left out of the collapsed composer. Choosing a model already selects its profile and environment;
 * the relay and MCP servers live in Settings, and files are linked by typing `@`.
 */
const COLLAPSED_OMITTED_CONTROL_IDS: readonly AgentInputControlId[] = ['profile', 'env', 'server', 'mcp', 'linkedFiles'];

function sortControlIdsInRegistryOrder(controlIds: readonly AgentInputControlId[]): AgentInputControlId[] {
    const requested = new Set(controlIds);
    return AGENT_INPUT_CONTROL_REGISTRY
        .map((control) => control.id)
        .filter((controlId) => requested.has(controlId));
}

export function resolveAgentInputControlLines(params: Readonly<{
    layout: AgentInputActionBarLayout;
    controlIds: readonly AgentInputControlId[];
}>): AgentInputResolvedControlLines {
    const orderedControlIds = sortControlIdsInRegistryOrder(params.controlIds);

    if (params.layout === 'collapsed') {
        return {
            layout: params.layout,
            primary: COLLAPSED_INLINE_CONTROL_IDS.filter((controlId) => orderedControlIds.includes(controlId)),
            secondary: [],
            collapsed: [
                ...COLLAPSED_LEADING_MENU_CONTROL_IDS.filter((controlId) => orderedControlIds.includes(controlId)),
                ...orderedControlIds.filter((controlId) => ![
                    ...COLLAPSED_INLINE_CONTROL_IDS,
                    ...COLLAPSED_LEADING_MENU_CONTROL_IDS,
                    ...COLLAPSED_OMITTED_CONTROL_IDS,
                ].includes(controlId)),
            ],
        };
    }

    const primary: AgentInputControlId[] = [];
    const secondary: AgentInputControlId[] = [];
    for (const controlId of orderedControlIds) {
        const descriptor = findAgentInputControlDescriptor(controlId);
        if (!descriptor) continue;
        if (descriptor.line === 'secondary') {
            secondary.push(controlId);
            continue;
        }
        primary.push(controlId);
    }

    return {
        layout: params.layout,
        primary,
        secondary,
        collapsed: [],
    };
}
