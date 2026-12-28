import { describe, expect, it } from 'vitest';

import { getSettingsStackScreenDefinitions } from './settingsRouteRegistry';

describe('settingsRouteRegistry', () => {
    it('gives the prompts navigator ownership of its screen headers', () => {
        const settings = getSettingsStackScreenDefinitions((key) => key);
        expect(settings.find((entry) => entry.name === 'prompts')?.options.headerShown).toBe(false);
        expect(settings.some((entry) => entry.name.startsWith('prompts/'))).toBe(false);

        const prompts = getSettingsStackScreenDefinitions((key) => key, 'prompts');
        expect(prompts.find((entry) => entry.name === 'docs/index')?.options).toMatchObject({
            headerTitle: 'promptLibrary.prompts',
            headerShown: true,
        });
        expect(prompts.find((entry) => entry.name === 'index')?.options.headerTitle).toBe('settings.prompts');
        expect(prompts.some((entry) => entry.name === 'account')).toBe(false);
    });

    it('gives only the main settings page the way back home, and only when asked for', () => {
        const headerLeft = () => null;
        const withHome = getSettingsStackScreenDefinitions((key) => key, 'settings', headerLeft);
        expect(withHome.filter((entry) => entry.options.headerLeft).map((entry) => entry.name)).toEqual(['index']);
        expect(withHome.find((entry) => entry.name === 'index')?.options.headerLeft).toBe(headerLeft);
        expect(getSettingsStackScreenDefinitions((key) => key).some((entry) => entry.options.headerLeft)).toBe(false);
        expect(getSettingsStackScreenDefinitions((key) => key, 'prompts', headerLeft).some((entry) => entry.options.headerLeft)).toBe(false);
    });

    it('registers the actions detail route chrome', () => {
        const definitions = getSettingsStackScreenDefinitions((key) => key);
        const routeNames = definitions.map((definition) => definition.name);

        expect(routeNames).toContain('actions/[actionId]');
        expect(routeNames).toContain('dictation');
    });

    it('gives native login import the shared settings header and back navigation', () => {
        const definition = getSettingsStackScreenDefinitions((key) => key)
            .find((entry) => entry.name === 'connected-services/import');

        expect(definition?.options).toMatchObject({
            headerTitle: 'connectedServices.importAccounts.title',
            headerBackTitle: 'common.back',
            headerShown: true,
        });
    });

    it('keeps the plan header to the way back because the page draws its own title', () => {
        const definition = getSettingsStackScreenDefinitions((key) => key).find((entry) => entry.name === 'plan');

        expect(definition?.options).toMatchObject({ headerTitle: '', headerShown: true, headerBackTitle: 'common.back' });
    });
});
