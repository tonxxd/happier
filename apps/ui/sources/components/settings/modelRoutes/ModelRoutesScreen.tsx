import * as React from 'react';
import { useRouter } from 'expo-router';
import { useUnistyles } from 'react-native-unistyles';

import { Icon } from '@/components/ui/icons/Icon';
import { Item } from '@/components/ui/lists/Item';
import { ItemGroup } from '@/components/ui/lists/ItemGroup';
import { ItemList } from '@/components/ui/lists/ItemList';
import { normalizeAcpCatalogSettingsV1 } from '@/sync/domains/acpCatalog/normalizeAcpCatalogSettingsV1';
import { readModelRouteProviders } from '@/sync/domains/modelRoutes/modelRouteProviders';
import { useSetting } from '@/sync/domains/state/storage';
import { t } from '@/text';

/** Every custom agent with the providers that serve its model, in the order they are tried. */
export const ModelRoutesScreen = React.memo(function ModelRoutesScreen() {
    const { theme } = useUnistyles();
    const router = useRouter();
    const catalog = useSetting('acpCatalogSettingsV1');
    const modelRoutes = useSetting('modelRoutesV1');
    const agents = React.useMemo(
        () => normalizeAcpCatalogSettingsV1(catalog).backends
            .map((backend) => ({ id: backend.id, title: backend.title || backend.name }))
            .sort((a, b) => a.title.localeCompare(b.title)),
        [catalog],
    );

    return (
        <ItemList>
            <ItemGroup title={t('settingsModelRoutes.agentsTitle')} footer={t('settingsModelRoutes.agentsFooter')}>
                {agents.map((agent) => {
                    const order = readModelRouteProviders(modelRoutes, agent.id)
                        .filter((provider) => provider.enabled)
                        .map((provider) => provider.name);
                    return (
                        <Item
                            key={agent.id}
                            testID={`settings.modelRoutes.agent.${agent.id}`}
                            title={agent.title}
                            subtitle={order.length > 0 ? order.join(' → ') : t('settingsModelRoutes.noProviders')}
                            icon={<Icon name="shuffle" size={29} color={theme.colors.accent.indigo} />}
                            onPress={() => router.push(`/settings/model-route?backendId=${encodeURIComponent(agent.id)}`)}
                        />
                    );
                })}
                {agents.length === 0 ? (
                    <Item
                        testID="settings.modelRoutes.addAgent"
                        title={t('settings.acpCatalogAddBackend')}
                        subtitle={t('settingsModelRoutes.noAgents')}
                        icon={<Icon name="plus-circle" size={29} color={theme.colors.state.success.foreground} />}
                        onPress={() => router.push('/settings/acp-backend')}
                    />
                ) : null}
            </ItemGroup>
        </ItemList>
    );
});
