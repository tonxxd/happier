import type { NewSessionAutomationDraft } from '@/sync/domains/automations/automationDraft';

export function resolveEffectiveAutomationDraft(params: {
    draft: NewSessionAutomationDraft;
    automationsEnabled: boolean;
}): NewSessionAutomationDraft {
    if (params.automationsEnabled) {
        return params.draft;
    }
    if (!params.draft.enabled) {
        return params.draft;
    }
    return {
        ...params.draft,
        enabled: false,
    };
}

/** Automations start from their own screen; an ordinary new session does not offer to become one. */
export function shouldShowAutomationActionChips(params: {
    automationsEnabled: boolean;
    draft: NewSessionAutomationDraft;
}): boolean {
    return params.automationsEnabled && params.draft.enabled;
}
