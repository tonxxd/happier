import { describe, expect, it } from 'vitest';

import {
    resolveEffectiveAutomationDraft,
    shouldShowAutomationActionChips,
} from '@/components/sessions/new/modules/automationFeatureGate';
import { DEFAULT_NEW_SESSION_AUTOMATION_DRAFT } from '@/sync/domains/automations/automationDraft';

describe('automationFeatureGate', () => {
    it('disables automation draft execution when server support is unavailable', () => {
        const draft = {
            enabled: true,
            name: 'Nightly',
            description: '',
            scheduleKind: 'interval' as const,
            everyMinutes: 30,
            cronExpr: '0 * * * *',
            timezone: null,
        };

        expect(resolveEffectiveAutomationDraft({ draft, automationsEnabled: false })).toEqual({
            ...draft,
            enabled: false,
        });
    });

    it('keeps automation draft unchanged when support is available', () => {
        const draft = {
            enabled: true,
            name: 'Nightly',
            description: '',
            scheduleKind: 'interval' as const,
            everyMinutes: 30,
            cronExpr: '0 * * * *',
            timezone: null,
        };
        expect(resolveEffectiveAutomationDraft({ draft, automationsEnabled: true })).toEqual(draft);
        const visible = (automationsEnabled: boolean, enabled: boolean) => (
            shouldShowAutomationActionChips({ automationsEnabled, draft: { ...DEFAULT_NEW_SESSION_AUTOMATION_DRAFT, enabled } })
        );
        expect(visible(true, true)).toBe(true);
        expect(visible(false, true)).toBe(false);
        // An ordinary new session does not offer to become an automation.
        expect(visible(true, false)).toBe(false);
    });
});
